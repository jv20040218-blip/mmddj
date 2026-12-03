if (/YunTavern\//.test(navigator.userAgent)) {
    window.__YT_TABLET__ = true;
    const {parseResponse} = await import('/scripts/ark-tablet-parse.mjs');
    window.__ARK_TABLET_PARSE__ = parseResponse;
    const nativeJson = Response.prototype.json;
    // Runtime loaders construct an anonymous Response around the decompressed
    // story stream. Preserve the ordinary Response contract while parsing it
    // in a worker; fetching and final data structures stay compatible.
    Response.prototype.json = function () {
        if (!this.url && this.body) return parseResponse(this);
        return nativeJson.call(this);
    };
    await import('/scripts/extensions/third-party/mmddj/clients/cloud-tavern/sync/tablet-adapter.mjs?v=0.10.0');
}
