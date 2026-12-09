// Bundle unklog and its dependencies into one file for the Linux packages: bun scripts/bundle.ts
// Output: build/unklog.mjs, run by the Node.js runtime shipped inside the .deb/.rpm.

const pkg = await Bun.file('package.json').json();

// Ink loads its React devtools integration only in development; leave that package out.
const noDevtools: Bun.BunPlugin = {
  name: 'no-react-devtools',
  setup(build) {
    build.onResolve({ filter: /^react-devtools-core$/ }, () => ({ path: 'react-devtools-core', namespace: 'stub' }));
    build.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export default {};', loader: 'js' }));
  },
};

const result = await Bun.build({
  entrypoints: ['src/cli.ts'],
  target: 'node',
  format: 'esm',
  outdir: 'build',
  naming: 'unklog.mjs',
  minify: true,
  define: { 'process.env.NODE_ENV': '"production"', UNKLOG_VERSION: JSON.stringify(pkg.version) },
  plugins: [noDevtools],
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}
console.log(`bundled build/unklog.mjs (unklog ${pkg.version})`);
