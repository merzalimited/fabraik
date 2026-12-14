# Publishing the docs site online

With `docsSite` set to `online`, the workflow `docs-site-build.yml` runs on each push to `main`. It builds the
pushed commit's site with no secret and no environment and keeps `docs-site/build` as the build output `docs-site`
for seven days. It publishes nothing: where and how the site is hosted is the repository's own choice, and no
install or update writes a publishing workflow, host account, credential or sign-in.

The output is the main branch's site. It names the newest published release and links no release site.
The build sends the browser only the workflow metadata that the agents notes on the pages it renders use: the shared file paths those pages are read from, the runtimes a noted skill or seat page names, the names of the vendored skills among the noted pages, and the canonical repository name only where a note says to change an installed shared file there. A build whose rendered notes use none of them, such as one whose profile leaves `agentsNoteGroups` empty, sends none of the shared file paths, vendored skill names, runtimes or canonical repository name. Page titles, navigation and each page's source line still name the pages it renders, including a vendored skill page's Previous and Next labels.


A host serves the output as it is when it serves the folder at the root of the `https` origin the profile's `url`
names, with no path, since the site's links start at that root.

The docs site install guide that comes with the workflow's distribution gives a worked example of publishing it.
