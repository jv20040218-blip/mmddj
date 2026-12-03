// Mounted after SillyTavern's login and CSRF middleware, before native endpoints.
import {createSyncStore} from './server-store.mjs';
import {createHistoryReader} from './history-store.mjs';

export function installTabletSync(app, options = {}) {
    const users = new Map();
    function storeFor(request) {
        const directories = request.user?.directories;
        if (!directories?.root || !directories.chats || !directories.worlds) {
            const error = new Error('authentication_required'); error.status = 401; throw error;
        }
        if (!users.has(directories.root)) {
            const store = createSyncStore(directories, {permitWrites: options.permitWrites === true});
            store.history = createHistoryReader(directories);
            users.set(directories.root, store);
        }
        return users.get(directories.root);
    }
    function respond(action) {
        return async (request, response) => {
            try {
                response.set('Cache-Control', 'no-store');
                const result = await action(storeFor(request), request);
                if (result === null) return response.status(404).json({error: 'commit_not_found'});
                if (result.revision) response.set('X-Chat-Revision', result.revision);
                response.json(result);
            } catch (error) {
                const status = error.status || (error.code === 'ENOENT' ? 404 : 500);
                response.status(status).json({error: status === 500 ? 'sync_storage_error' : (error.code || error.message)});
            }
        };
    }
    // Recover a journal before any existing API can read or write either file.
    app.use('/api', (request, response, next) => {
        try { storeFor(request).recover(); next(); }
        catch (error) { response.status(error.status || 503).json({error: 'sync_recovery_required'}); }
    });
    const prefix = '/api/ark-app-sync/v1';
    app.get(prefix + '/capabilities', respond((store, request) => ({...store.capabilities(),
        user: request.user.profile?.handle || request.user.handle || 'default-user'})));
    app.post(prefix + '/snapshot', respond((store, request) => store.snapshot(request.body.session)));
    app.post(prefix + '/commit', respond((store, request) => store.commit(request.body)));
    app.get(prefix + '/commits/:id', respond((store, request) => store.status(request.params.id)));
    app.post(prefix + '/fork', respond((store, request) => store.fork(request.body)));
    app.post(prefix + '/history/index', respond((store, request) => store.history.describe(request.body.session)));
    app.post(prefix + '/history/page', respond((store, request) => store.history.page(request.body.session,
        request.body.revision, request.body.page)));
}
