// jsdom has no layout engine; ProseMirror calls these when scrolling/measuring.
// Stub only when missing so a real implementation is never overridden.
const emptyRect = {
    x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0,
    toJSON: () => ({}),
} as DOMRect;
const emptyRects = () => [] as unknown as DOMRectList;

if (typeof Range !== "undefined") {
    Range.prototype.getClientRects ??= emptyRects;
    Range.prototype.getBoundingClientRect ??= () => emptyRect;
}
if (typeof Element !== "undefined") {
    Element.prototype.getClientRects ??= emptyRects;
}
