// Fabraik's own site adds its workflow guide and live reference pages to the shared configuration.
const path = require('node:path');

const guideNames = [
  'AI-WORKFLOW',
  'AI-WORKFLOW-board',
  'AI-WORKFLOW-enforcement',
  'AI-WORKFLOW-evidence',
  'AI-WORKFLOW-job',
  'AI-WORKFLOW-runtimes',
  'AI-WORKFLOW-seats',
];
const reference = [
  { to: '/reference/what-ships', label: 'What ships' },
  { to: '/reference/seat-models', label: 'Seat models' },
  { to: '/reference/settings-keys', label: 'Settings keys' },
];
const historicalSlugs = new Map([
  ...guideNames.map((name) => /** @type {const} */ ([path.resolve(__dirname, '../workflow', name + '.md'), '/docs/' + name])),
  ...reference.map(({ to }) => /** @type {const} */ ([path.resolve(__dirname, 'fabraik-reference', path.basename(to) + '.mdx'), to])),
]);

module.exports = async function fabraikSiteConfig() {
  const { default: shared } = await import('./docusaurus.config.mjs');
  const { referencePagesPlugin } = await import('./fabraik-reference-pages.mjs');
  const [presetName, preset] = shared.presets[0];
  const { navbar } = shared.themeConfig;
  const [guides, search] = navbar.items;
  const docsPreset = /** @type {const} */ ([presetName, {
    ...preset,
    theme: { customCss: [preset.theme.customCss, './src/css/fabraik-reference.css'] },
  }]);

  return {
    ...shared,
    markdown: {
      ...shared.markdown,
      async parseFrontMatter(params) {
        const parsed = await shared.markdown.parseFrontMatter(params);
        const slug = historicalSlugs.get(path.resolve(params.filePath));
        return { ...parsed, frontMatter: { ...parsed.frontMatter, ...(slug !== undefined && { slug }) } };
      },
    },
    plugins: [...shared.plugins, referencePagesPlugin],
    themeConfig: {
      ...shared.themeConfig,
      navbar: {
        ...navbar,
        items: [guides, { type: 'dropdown', label: 'Reference', position: 'left', items: reference }, search],
      },
    },
    presets: [docsPreset],
  };
};
