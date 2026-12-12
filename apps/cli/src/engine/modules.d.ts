// webtorrent@3 and bittorrent-tracker@11 ship no TypeScript types; the
// engine wraps them behind ./types.ts so `any` stays contained here.
declare module "webtorrent" {
  const WebTorrent: any;
  export default WebTorrent;
}
