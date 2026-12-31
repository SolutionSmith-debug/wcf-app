// Zoom's screen comes here when someone leaves the call. The page around it says what's next.
if (window.parent !== window) window.parent.postMessage({ kind: "left" }, location.origin);
