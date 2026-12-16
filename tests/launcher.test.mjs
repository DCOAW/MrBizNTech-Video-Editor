import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

test('Mac launcher resolves the repo, checks before launch and finds optional Whisper', {skip:process.platform==='win32'}, async t=>{
  const home=await mkdtemp(join(tmpdir(),'editor launch '));
  t.after(()=>rm(home,{recursive:true,force:true}));
  const bin=join(home,'.herk-whisper','bin');
  await mkdir(bin,{recursive:true});
  await writeFile(join(bin,'whisper'),'#!/bin/sh\nexit 0\n',{mode:0o755});
  // No install, browser or real server in the command dispatch test.
  await writeFile(join(home,'npm'),`#!/bin/sh
test -f editor/server.mjs || exit 3
test "$(command -v whisper)" = "$HOME/.herk-whisper/bin/whisper" || exit 4
echo "$*"
exit "$CHECK_STATUS"
`,{mode:0o755});
  const invoke=(args,legacy=false,status=0)=>spawnSync(
    fileURLToPath(new URL(legacy?'../scripts/Start-Editor.command':'../Start-Editor.command',import.meta.url)),args,
    {cwd:home,encoding:'utf8',env:{...process.env,HOME:home,PATH:home+':'+process.env.PATH,CHECK_STATUS:String(status)}});
  for (const [args,expected] of [[[],'run editor:check\nstart'],[['--check'],'run editor:check'],
    [['--dev'],'run editor:check\nrun dev'],[['--no-open'],'run editor:check\nrun editor'],
    [['--setup'],'ci --omit=dev\nrun editor:check\nstart']]) {
    const result=invoke(args);
    assert.equal(result.status,0,result.stderr);
    assert.equal(result.stdout.split('\n').filter(line=>/^(run |ci |start$)/.test(line)).join('\n'),expected);
  }
  assert.ok(invoke(['--no-open'],true).stdout.endsWith('run editor\n'));
  assert.equal(invoke(['--invalid']).status,2);
  const failed=invoke([],false,5);
  assert.equal(failed.status,5);
  assert.ok(!failed.stdout.includes('\nstart\n'));
});
