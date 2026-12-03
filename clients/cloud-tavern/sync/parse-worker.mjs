self.onmessage = async event => {
    const {id, buffer, gzip} = event.data;
    try {
        const response = gzip ? new Response(new Response(buffer).body.pipeThrough(new DecompressionStream('gzip'))) : new Response(buffer);
        const value = await response.json();
        self.postMessage({id, value});
    } catch (error) { self.postMessage({id, error: error.message}); }
};
