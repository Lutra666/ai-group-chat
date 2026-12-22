module.exports = {
  appId: 'com.lutra666.nexus',
  productName: 'NEXUS',
  directories: { output: 'release-dist', buildResources: 'public' },
  asar: false,
  npmRebuild: false,
  files: [
    'desktop/**/*', 'server/**/*', 'dist/**/*', 'public/**/*',
    'connector/**/*', 'mcp/**/*', 'package.json',
    '!tests/**', '!docs/**', '!server/**/*.test.js'
  ],
  extraResources: [{ from: 'skills', to: 'skills' }],
  win: {
    target: [
      { target: 'nsis', arch: ['x64'] },
      { target: 'portable', arch: ['x64'] }
    ],
    icon: 'public/icons/icon-512.png'
  },
  nsis: {
    oneClick: false,
    allowToChangeInstallationDirectory: true,
    shortcutName: 'NEXUS 群聊',
    artifactName: 'NEXUS-Setup-${version}.${ext}'
  },
  portable: {
    artifactName: 'NEXUS-Portable-${version}.${ext}',
    requestExecutionLevel: 'user'
  }
};
