// Serves this checkout's built docs-site/build/ on a free local port and prints the address. It takes no arguments and does not
// rebuild; a missing docs-site/build/ is served as 404s. Serving uses the options `docusaurus serve` passes for this site.
// Exit status: 1 could not listen, 2 an argument was given. Ctrl+C ends it through the default SIGINT, with no handler.
import { builtSiteDirectory, serveBuiltSite } from './serve.mjs';

if (process.argv.length > 2) {
  console.error('usage: npm run docs:preview (it takes no arguments)');
  process.exitCode = 2;
} else {
  try {
    const { address } = await serveBuiltSite();
    console.log(`Serving ${builtSiteDirectory} at ${address}`);
  } catch (error) {
    console.error(`docs:preview: could not listen: ${/** @type {Error} */ (error).message}`);
    process.exitCode = 1;
  }
}
