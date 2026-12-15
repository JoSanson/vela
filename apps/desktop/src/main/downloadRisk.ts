import { extname } from 'node:path';

/**
 * File types that run code, mount a volume or change system settings when opened: the download is
 * held until the user confirms. A deny-list by nature misses new types; it covers what the three
 * desktop systems launch on a double click.
 */
const DANGEROUS_EXT = new Set([
  // Windows programs, installers and scripts
  ...['.exe', '.msi', '.msix', '.msp', '.com', '.scr', '.pif', '.cpl', '.msc', '.gadget'],
  ...['.bat', '.cmd', '.ps1', '.psm1', '.vbs', '.vbe', '.js', '.jse', '.wsf', '.wsh', '.hta', '.reg'],
  // Windows files that point at, or carry, something to run
  ...['.lnk', '.url', '.scf', '.chm', '.hlp', '.appref-ms', '.application', '.xbap', '.iso', '.img', '.vhd'],
  // macOS
  ...['.dmg', '.pkg', '.mpkg', '.app', '.command', '.terminal', '.scpt', '.scptd', '.applescript'],
  ...['.workflow', '.action', '.inetloc', '.fileloc', '.mobileconfig', '.prefpane', '.osax'],
  // Linux and cross-platform
  ...[
    '.sh',
    '.bash',
    '.zsh',
    '.csh',
    '.ksh',
    '.run',
    '.desktop',
    '.deb',
    '.rpm',
    '.appimage',
    '.jar',
    '.apk',
  ],
]);

export function isDangerousDownload(filename: string): boolean {
  // Windows drops trailing dots and spaces: "setup.exe." runs as setup.exe.
  return DANGEROUS_EXT.has(extname(filename.replace(/[. ]+$/, '')).toLowerCase());
}
