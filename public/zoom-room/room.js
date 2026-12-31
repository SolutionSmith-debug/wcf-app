// The framed room: Zoom's own web screen for one meeting. It asks the app's page around it for what to join (src/components/ClassCall.tsx),
// takes that from our own page only, and keeps none of it. Messages: src/lib/class-call.ts.
(() => {
  const page = window.parent, here = location.origin, sdk = here + "/zoom-room/sdk/lib";
  if (page === window) return;
  const say = (m) => page.postMessage(m, here);
  const failed = (e) => say({ kind: "failed", code: Number(e && e.errorCode) || 0 });
  if (!window.ZoomMtg) return failed();
  ZoomMtg.setZoomJSLib(sdk, "/av");
  ZoomMtg.preLoadWasm();
  ZoomMtg.prepareWebSDK();
  ZoomMtg.i18n.load("en-US");
  let asked = false;
  window.addEventListener("message", (e) => {
    if (asked || e.origin !== here || e.source !== page || !e.data || e.data.kind !== "join") return;
    asked = true;
    const r = e.data.room;
    ZoomMtg.init({
      leaveUrl: here + "/zoom-room/left.html", patchJsMedia: true, leaveOnPageUnload: true, disableInvite: true,
      success: () => ZoomMtg.join({
        signature: r.signature, meetingNumber: r.meeting, passWord: r.pass, userName: r.name, userEmail: r.email,
        ...(r.tk ? { tk: r.tk } : {}), ...(r.zak ? { zak: r.zak } : {}),
        success: () => say({ kind: "joined" }), error: failed,
      }),
      error: failed,
    });
  });
  say({ kind: "ready" });
})();
