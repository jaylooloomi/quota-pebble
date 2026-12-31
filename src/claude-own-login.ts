import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { checkProfilePath } from './profile-path';
// The Claude Code login of an added account, in a folder of its own as in Orca (MIT, see
// THIRD_PARTY_NOTICES.md). Each sign-in gets a new folder and counts only once it is
// complete, so a cancelled one leaves the login before it as it was.
const FOLDER = /^claude-code-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export class ClaudeOwnLogin {
  private folder?: string;
  private starting?: string;
  // A record that cannot be read says nothing about which folder is in use, so none is deleted.
  private unreadable = false;
  constructor(private root: string) {
    try {
      const saved = JSON.parse(readFileSync(this.record, 'utf8'));
      if (typeof saved?.folder !== 'string' || !FOLDER.test(saved.folder)) throw Error();
      if (existsSync(path.join(root, saved.folder))) this.folder = saved.folder;
    } catch (error) { this.unreadable = (error as NodeJS.ErrnoException).code !== 'ENOENT'; }
    this.cleanupPending = this.leftovers().length > 0;
  }
  private get record() { return path.join(this.root, 'claude-code-login.json'); }
  /** The folder Claude Code uses as CLAUDE_CONFIG_DIR, or undefined before the first sign-in. */
  get directory() { return this.folder && path.join(this.root, this.folder); }
  cleanupPending = false;
  begin() {
    checkProfilePath(this.root);
    this.starting = `claude-code-${randomUUID()}`;
    const directory = path.join(this.root, this.starting);
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    return directory;
  }
  /** Switches to the folder of `begin`. Writing the record is the only step that counts. */
  commit() {
    if (!this.starting) throw Error('No sign-in');
    checkProfilePath(this.root);
    writeFileSync(this.record + '.tmp', JSON.stringify({ version: 1, folder: this.starting }), { mode: 0o600, flush: true });
    renameSync(this.record + '.tmp', this.record);
    this.folder = this.starting; this.starting = undefined; this.unreadable = false;
  }
  abandon() { this.starting = undefined; }
  forget() {
    checkProfilePath(this.root);
    rmSync(this.record, { force: true });
    this.folder = undefined; this.unreadable = false;
  }
  /** Every folder of a sign-in, also of one that is no longer or not yet in use. */
  all(): string[] {
    try { return readdirSync(this.root).filter(name => FOLDER.test(name) && lstatSync(path.join(this.root, name)).isDirectory()).map(name => path.join(this.root, name)); }
    catch { return []; }
  }
  private leftovers() {
    return this.unreadable ? [] : this.all().filter(directory => ![this.folder, this.starting].includes(path.basename(directory)));
  }
  async clean(before: (directory: string) => Promise<unknown> = async () => {}) {
    checkProfilePath(this.root);
    try {
      for (const directory of this.leftovers()) { await before(directory); await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
    } finally { this.cleanupPending = this.leftovers().length > 0; }
  }
}
