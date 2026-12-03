export async function exportLocalSnapshot(snapshot, bridge, token, progress = () => {}) {
    const text = JSON.stringify(snapshot);
    if (bridge?.beginExport && token) {
        const bytes = new TextEncoder().encode(text);
        if (!bridge.beginExport(token, bytes.length)) throw new Error('无法准备本机导出文件，请检查可用空间');
        for (let offset = 0; offset < bytes.length; offset += 32768) {
            const part = bytes.subarray(offset, Math.min(offset + 32768, bytes.length));
            const encoded = btoa(String.fromCharCode(...part));
            if (!bridge.appendExport(token, encoded)) throw new Error('导出写入失败，存档副本仍保留');
            if (offset % (32768 * 16) === 0) {
                progress(Math.round((offset + part.length) / bytes.length * 100));
                await new Promise(resolve => setTimeout(resolve, 0));
            }
        }
        if (!bridge.finishExport(token)) throw new Error('导出文件未完整写入，请重试');
        return '请选择导出文件的保存位置';
    }
    const url = URL.createObjectURL(new Blob([text], {type: 'application/json'}));
    const anchor = document.createElement('a');
    anchor.href = url; anchor.download = '云酒馆本机待同步存档.json'; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return '已发起本机存档下载';
}
