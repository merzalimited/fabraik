// Serves this checkout's built docs-site/build/ on a free local port, with the options `docusaurus serve` passes for
// this site, and gives the server and its address. It does not rebuild; a missing docs-site/build/ is served as 404s.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
// @ts-ignore serve-handler is a site package the root type check never installs; @ts-expect-error fails where it is.
import serveHandler from 'serve-handler';

export const builtSiteDirectory = fileURLToPath(new URL('./build', import.meta.url));

/** Starts the server and settles once it listens; rejects with the listen error otherwise. */
export async function serveBuiltSite() {
  const server = createServer((request, response) =>
    serveHandler(request, response, { public: builtSiteDirectory, cleanUrls: true, directoryListing: false }));
  // Port 0 lets the system choose and bind in one call, so servers started together never take the same port.
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  return { server, address: `http://127.0.0.1:${port}/` };
}
