import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { join, resolve, isAbsolute, sep } from 'node:path';
import { lstat, readFile, realpath, writeFile, mkdtemp, rename, rm, unlink } from 'node:fs/promises';
import { promisify } from 'node:util';
import { copyLibrary } from './library-copy.mjs';

const run = promisify(execFile);
const marker = '.newstrack-id';
const unavailable = '无法访问数据文件夹。请检查位置和读写权限后重试。';

async function pickFolder() {
  const windows = [
    'Add-Type -AssemblyName System.Windows.Forms',
    '$dialog = New-Object System.Windows.Forms.FolderBrowserDialog',
    '[Console]::OutputEncoding = [Text.UTF8Encoding]::new()',
    'if ($dialog.ShowDialog() -eq "OK") { Write-Output $dialog.SelectedPath }'
  ].join('\n');
  const [command,args] = process.platform === 'darwin'
    ? ['/usr/bin/osascript',['-e','POSIX path of (choose folder with prompt "Newstrack")']]
    : process.platform === 'win32'
      ? ['powershell.exe',['-NoProfile','-STA','-Command',windows]]
      : ['zenity',['--file-selection','--directory','--title=Newstrack']];
  try {
    const {stdout} = await run(command,args,{timeout:120000});
    return stdout.replace(/[\r\n]+$/,'');
  } catch (error) {
    if (process.platform === 'darwin' ? error.stderr?.includes('(-128)') : error.code===1 && !error.stderr) return '';
    throw Error('无法打开系统文件夹选择器，请在运行 Newstrack 的电脑上重试。');
  }
}

export async function revealFolder(dir,name) {
  const command = process.platform==='darwin' ? '/usr/bin/open' : process.platform==='win32' ? 'explorer.exe' : 'xdg-open';
  const args=name && process.platform==='darwin' ? ['-R',join(dir,name)] : [dir];
  try { await run(command,args,{timeout:15000}); }
  catch { throw Error('无法打开文件夹。'); }
}

async function inspect(path) {
  try { return await lstat(path); }
  catch (error) { if (error.code==='ENOENT') return null; throw error; }
}
async function directory(path) {
  const info = await inspect(path);
  if (!info?.isDirectory()) throw Error(unavailable);
  return info;
}

function overlaps(a,b) {
  if (process.platform !== 'linux') { a=a.toLowerCase(); b=b.toLowerCase(); }
  return (a+sep).startsWith(b+sep) || (b+sep).startsWith(a+sep);
}

// The browser only receives an expiring ticket for a directory the user chose
// in the OS picker. A request cannot nominate an arbitrary server-side path.
export class LibraryStorage {
  constructor(local, chooseFolder=pickFolder) {
    this.local=resolve(local);
    this.chooseFolder=chooseFolder;
    this.file=join(this.local,'.newstrack-location.json');
    this.selection={directory:this.local,id:'default'};
  }
  async init() {
    if (!await inspect(this.file)) return;
    const stored=JSON.parse(await readFile(this.file,'utf8'));
    // Older builds recorded a mode instead of a folder. Keep any external
    // library intact and use this installation's own local data.
    if (stored.mode && !stored.directory) return;
    if (!isAbsolute(stored.directory || '') || !/^[a-f0-9-]{36}$/.test(stored.id)) throw Error('存储位置配置无效');
    this.selection=stored;
  }
  async open({directory:dir,id}=this.selection) {
    if (id==='default') return {dir:this.local};
    const original=await directory(dir);
    const checkStorage=async()=>{
      const current=await directory(dir);
      if (current.dev!==original.dev || current.ino!==original.ino ||
          !(await inspect(join(dir,'desk.json')))?.isFile() ||
          !(await inspect(join(dir,marker)))?.isFile() ||
          await readFile(join(dir,marker),'utf8')!==id) throw Error(unavailable);
    };
    await checkStorage();
    for (const name of ['originals','images','candidate-evidence','chats','backups','connections.json','smart-connections.json','connections.json.tmp','smart-connections.json.tmp','desk.json.tmp']) {
      if ((await inspect(join(dir,name)))?.isSymbolicLink()) throw Error(unavailable);
    }
    return {dir,checkStorage};
  }
  async choose() {
    if (this.picking) throw Error('请先完成当前的文件夹选择。');
    this.picking=true;
    this.pending=null;
    try {
      const picked=await this.chooseFolder();
      if (!picked) return {cancelled:true};
      if (!isAbsolute(picked)) throw Error(unavailable);
      const parent=await realpath(picked);
      const stat=await directory(parent);
      const target=join(parent,'Newstrack');
      const source=await realpath(this.selection.directory);
      if (overlaps(source,target) || overlaps(await realpath(this.local),target))
        throw Error('请选择当前资料库以外的文件夹。');
      if (await inspect(target)) throw Error('该位置已有 Newstrack 文件夹，请另选位置。');
      const ticket=randomUUID();
      this.pending={parent,stat,source,target,ticket,expires:Date.now()+300000};
      return {ticket,directory:target};
    } finally { this.picking=false; }
  }
  async move(ticket,checkSource) {
    const choice=this.pending;
    if (!choice || ticket!==choice.ticket || Date.now()>choice.expires)
      throw Error('文件夹选择已失效，请重新选择。');
    this.pending=null;
    const {parent,stat,source,target}=choice;
    const check=async()=>{
      if (await realpath(parent)!==parent) throw Error(unavailable);
      const current=await directory(parent);
      if (current.dev!==stat.dev || current.ino!==stat.ino) throw Error(unavailable);
      if (await inspect(target)) throw Error('该位置已有 Newstrack 文件夹，请另选位置。');
      await checkSource();
    };
    await check();
    const staging=await mkdtemp(join(parent,'.newstrack-copy-'));
    const id=randomUUID();
    try {
      await copyLibrary(source,staging,check);
      await writeFile(join(staging,marker),id,{flag:'wx',mode:0o600});
      await check();
      await rename(staging,target);
      return {directory:target,id};
    } catch (error) {
      const current=await inspect(parent).catch(()=>null);
      if(current?.dev===stat.dev && current.ino===stat.ino)
        await rm(staging,{force:true,recursive:true}).catch(()=>{});
      throw error;
    }
  }
  async commit(selection) {
    const temp=this.file+'.'+randomUUID();
    try {
      await writeFile(temp,JSON.stringify(selection),{flag:'wx',mode:0o600});
      await rename(temp,this.file);
      this.selection=selection;
    } finally { await unlink(temp).catch(()=>{}); }
  }
}
