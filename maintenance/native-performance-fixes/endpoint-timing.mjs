// Starts after request decoding. It measures endpoint work, including save queues.
export function endpointTiming(request, response, next) {
    const started = performance.now(), original = response.writeHead;
    response.writeHead = function (...args) {
        if (!this.headersSent) {
            const marker = 'ark_endpoint;dur='+(performance.now()-started).toFixed(1);
            const existing = this.getHeader?.('Server-Timing');
            this.setHeader('Server-Timing', existing ? existing+', '+marker : marker);
        }
        return original.apply(this, args);
    };
    next();
}
