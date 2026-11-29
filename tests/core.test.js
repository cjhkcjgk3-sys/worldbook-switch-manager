import test from 'node:test';
import assert from 'node:assert/strict';
import { freshState, settingsWithDefaults, completeRound, status, entryKey, managed, setEntrySelection, freeze, unfreeze, supportedVersion, isCompatibleVersion, selectGreenCapVictims } from '../core.js';
const entry = { world: '人物', uid: 1 };
const key = entryKey(entry.world, entry.uid);
function complete(s, cfg, round, entries = []) { completeRound(s, cfg, `user-${round}`, round, entries); }

test('A11: delay 0 / cooldown 1, successful injection -> closed -> eligible, cycle repeats', () => {
    const s = freshState(), cfg = settingsWithDefaults();
    complete(s, cfg, 1, [entry]);
    assert.equal(status(s, cfg, entry.world, entry.uid, 1).blocked, false);
    assert.equal(status(s, cfg, entry.world, entry.uid, 2).blocked, true);
    complete(s, cfg, 2);
    assert.equal(status(s, cfg, entry.world, entry.uid, 3).blocked, false);
    complete(s, cfg, 3, [entry]);
    assert.equal(status(s, cfg, entry.world, entry.uid, 4).cooldown, 1);
});
test('A12: delay 2 / cooldown 2 is not reset by subsequent activations', () => {
    const s = freshState(), cfg = settingsWithDefaults({ delay: 2, cooldown: 2 });
    for (let n = 1; n <= 3; n++) complete(s, cfg, n, [entry]);
    assert.equal(s.auto[key].round, 1);
    assert.deepEqual([1, 2, 3, 4, 5, 6].map(n => status(s, cfg, entry.world, entry.uid, n).blocked), [false, false, false, true, true, false]);
});
test('A13: regeneration does not advance time or change eligibility for its logical round', () => {
    const s = freshState(), cfg = settingsWithDefaults();
    complete(s, cfg, 1, [entry]);
    complete(s, cfg, 1, [entry]);
    assert.equal(s.clock, 1);
    assert.equal(status(s, cfg, entry.world, entry.uid, 1).blocked, false);
    complete(s, cfg, 2);
    complete(s, cfg, 2);
    assert.equal(s.clock, 2);
    assert.equal(status(s, cfg, entry.world, entry.uid, 2).blocked, true);
});
test('A06–A08, A17: empty selection means all; persistent whole-book choice covers new entries', () => {
    const cfg = settingsWithDefaults();
    assert.equal(managed(cfg, '混合', 1), true);
    cfg.selection['混合'] = ['1'];
    assert.equal(managed(cfg, '混合', 2), false);
    cfg.selection['人物'] = '*';
    assert.equal(managed(cfg, '人物', 'new'), true);
    setEntrySelection(cfg, '人物', 1, false, [1, 2]);
    assert.deepEqual(cfg.selection['人物'], ['2']);
    cfg.selection = {};
    assert.equal(managed(cfg, '其他', 99), true);
});
test('A16: auto and manual close independently; cancelling manual never clears auto', () => {
    const s = freshState(), cfg = settingsWithDefaults({ cooldown: 2 });
    complete(s, cfg, 1, [entry]);
    freeze(s, [key], 4);
    assert.equal(status(s, cfg, entry.world, entry.uid).manual, 4);
    unfreeze(s, [key]);
    assert.equal(status(s, cfg, entry.world, entry.uid).blocked, true);
    freeze(s, [key], 4);
    assert.equal(status(s, cfg, entry.world, entry.uid, 4).cooldown, 0);
    assert.equal(status(s, cfg, entry.world, entry.uid, 4).manual, 2);
});
test('A19: master off releases every overlay and preserves rules', () => {
    const s = freshState(), cfg = settingsWithDefaults();
    complete(s, cfg, 1, [entry]); freeze(s, [key], 5);
    cfg.enabled = false;
    assert.equal(status(s, cfg, entry.world, entry.uid).blocked, false);
    assert.ok(s.auto[key]); assert.ok(s.manual[key]);
});
test('multiple books and same numeric UID never share a cycle', () => {
    const s = freshState(), cfg = settingsWithDefaults();
    complete(s, cfg, 1, [entry, { world: 'other', uid: 1 }]);
    assert.equal(Object.keys(s.auto).length, 2);
    assert.notEqual(entryKey('a.b', 'c'), entryKey('a', 'b.c'));
});
test('scope changes suspend only automatic rules, manual remains explicit', () => {
    const s = freshState(), cfg = settingsWithDefaults();
    complete(s, cfg, 1, [entry]);
    cfg.selection = { unrelated: '*' };
    assert.equal(status(s, cfg, entry.world, entry.uid).blocked, false);
    freeze(s, [key], 1);
    assert.equal(status(s, cfg, entry.world, entry.uid).blocked, true);
});
test('duration edits apply to future cycles and preserve already-established duration', () => {
    const s = freshState(), cfg = settingsWithDefaults({ delay: 1, cooldown: 2 });
    complete(s, cfg, 1, [entry]); cfg.cooldown = 20;
    assert.equal(status(s, cfg, entry.world, entry.uid, 4).cooldown, 1);
    assert.equal(status(s, cfg, entry.world, entry.uid, 5).blocked, false);
});

test('supports verified 1.18 and 1.19 stable versions, rejects prereleases and unrelated versions', () => {
    for (const v of ['1.18.0','1.18.1','1.19.0','1.18.2+test']) assert.equal(supportedVersion(v), true, v);
    for (const v of ['1.17.9','1.20.0','1.18.0-beta.1','2.18.0', null]) assert.equal(supportedVersion(v), false, v);
});

test('isCompatibleVersion accepts 1.18+ and prereleases, rejects <1.18', () => {
    for (const v of ['1.18.0', '1.18.1', '1.19.0', '1.20.0', '2.0.0', '1.18.0-beta.1', '1.19.0-rc1']) {
        assert.equal(isCompatibleVersion(v), true, v);
    }
    for (const v of ['1.17.9', '0.9.0', 'invalid', null, undefined, '']) {
        assert.equal(isCompatibleVersion(v), false, String(v));
    }
});

test('settingsWithDefaults migrates protectConstant to single includeConstant and normalizes cap settings', () => {
    const def = settingsWithDefaults();
    assert.equal(def.includeConstant, false);
    assert.equal(def.capEnabled, false);
    assert.equal(def.capLimit, 5);
    assert.equal(def.capAiMinHits, 1);
    assert.equal('protectConstant' in def, false);

    const oldProtected = settingsWithDefaults({ protectConstant: true, capEnabled: 1, capLimit: 0, capAiMinHits: 0 });
    assert.equal(oldProtected.includeConstant, false);
    assert.equal(oldProtected.capEnabled, true);
    assert.equal(oldProtected.capLimit, 1);
    assert.equal(oldProtected.capAiMinHits, 1);
    assert.equal('protectConstant' in oldProtected, false);

    const oldUnprotected = settingsWithDefaults({ protectConstant: false, capLimit: 12.9, capAiMinHits: 3.8 });
    assert.equal(oldUnprotected.includeConstant, true);
    assert.equal(oldUnprotected.capLimit, 12);
    assert.equal(oldUnprotected.capAiMinHits, 3);
    assert.equal('protectConstant' in oldUnprotected, false);

    const explicitWins = settingsWithDefaults({ protectConstant: true, includeConstant: true, storageNoticeSeen: true });
    assert.equal(explicitWins.includeConstant, true);
    assert.equal(explicitWins.storageNoticeSeen, true);
    assert.equal('protectConstant' in explicitWins, false);
});

test('native accepted green cap: mention priorities, fallback eligibility, dedup and successful quota', () => {
    const cfg=settingsWithDefaults({capEnabled:true,capLimit:2});
    const chat=[{is_user:true,mes:'older'},{is_user:false,mes:'model'},{is_user:true,mes:'latest'}];
    const es=[
        {world:'b',uid:1,key:['model']}, {world:'b',uid:2,key:['older']},
        {world:'b',uid:3,key:['latest']}, {world:'b',uid:4,key:['not in chat'],scanDepth:0},
        {world:'b',uid:5,key:[],constant:true}, {world:'b',uid:6,key:[],vectorized:true},
    ];
    assert.deepEqual(selectGreenCapVictims(es,chat,cfg,{scanDepth:10}).map(e=>e.uid),[1,4]);
    assert.deepEqual(selectGreenCapVictims(es,[],cfg).map(e=>e.uid),[3,4]);
    assert.deepEqual(selectGreenCapVictims(es,chat,cfg,{scanDepth:10},new Set([entryKey('b',4)])).map(e=>e.uid),[2,1]);
    const copies=[...es.slice(0,4),structuredClone(es[0])];
    assert.deepEqual(selectGreenCapVictims(copies,chat,cfg,{scanDepth:10}).map(e=>e.uid),[1,1,4]);
    const off=settingsWithDefaults({capEnabled:false});
    assert.deepEqual(selectGreenCapVictims(es,chat,off),[]);
    const scoped=settingsWithDefaults({capEnabled:true,capLimit:1,selection:{b:['1','3']}});
    assert.deepEqual(selectGreenCapVictims(es,chat,scoped).map(e=>e.uid),[1]);
});

test('green cap ranks by total mention frequency, merges overlapping aliases, and keeps latest user on top', () => {
    const cfg = settingsWithDefaults({ capEnabled: true, capLimit: 1 });
    const aiChat = [
        { is_user: false, mes: '路人乙刚路过门口。随后主角甲说话，主角甲点头，主角甲拔剑，主角甲转身，主角甲笑了。' },
    ];
    const es = [
        { world: 'b', uid: 1, key: ['主角甲'] },
        { world: 'b', uid: 2, key: ['路人乙'] },
    ];
    // 主角甲 appears later than 路人乙, but 5 hits > 1 hit -> keep uid 1, drop uid 2.
    assert.deepEqual(selectGreenCapVictims(es, aiChat, cfg, { scanDepth: 4 }).map(e => e.uid), [2]);

    // Overlapping aliases ('琪亚娜' + '琪亚娜·卡斯兰娜') at one spot must count as 1, not 2.
    const aliasChat = [{ is_user: false, mes: '琪亚娜·卡斯兰娜出现了。布洛妮娅回应，布洛妮娅笑了。' }];
    const aliasEntries = [
        { world: 'b', uid: 1, key: ['琪亚娜', '琪亚娜·卡斯兰娜'] },
        { world: 'b', uid: 2, key: ['布洛妮娅'] },
    ];
    assert.deepEqual(selectGreenCapVictims(aliasEntries, aliasChat, cfg, { scanDepth: 4 }).map(e => e.uid), [1]);

    // Latest user message beats high-frequency AI mention; high-frequency AI beats 1-hit older user.
    const mixedChat = [
        { is_user: true, mes: 'oldUser' },
        { is_user: false, mes: 'aiHero aiHero aiHero aiHero' },
        { is_user: true, mes: 'latestUser' },
    ];
    const mixedEntries = [
        { world: 'b', uid: 1, key: ['oldUser'] },
        { world: 'b', uid: 2, key: ['aiHero'] },
        { world: 'b', uid: 3, key: ['latestUser'] },
    ];
    assert.deepEqual(selectGreenCapVictims(mixedEntries, mixedChat, settingsWithDefaults({ capEnabled: true, capLimit: 2 }), { scanDepth: 5 }).map(e => e.uid), [1]);
    assert.deepEqual(selectGreenCapVictims(mixedEntries, mixedChat, cfg, { scanDepth: 5 }).map(e => e.uid), [2, 1]);
});

test('green cap regex counting supports lookbehind and resists zero-length regex loops', () => {
    const cfg = settingsWithDefaults({ capEnabled: true, capLimit: 1, capAiMinHits: 2 });
    const chat = [{ is_user: false, mes: '德丽莎看着文件，德丽莎笑了一声；丽莎在图书馆喝茶。' }];
    const es = [
        { world: 'b', uid: 1, key: ['/(?<!德)丽莎/'] }, // hits only '丽莎' (1 time < 2 -> blocked)
        { world: 'b', uid: 2, key: ['德丽莎'] },         // hits '德丽莎' (2 times >= 2 -> kept)
        { world: 'b', uid: 3, key: ['/(?=茶)/'] },       // zero-length lookahead -> must not loop infinitely
    ];
    assert.deepEqual(selectGreenCapVictims(es, chat, cfg, { scanDepth: 4 }).map(e => e.uid), [1, 3]);
});

test('AI mention threshold filters low-frequency AI-only entries while exempting user mentions, used quota, and non-chat native candidates', () => {
    const cfg = settingsWithDefaults({ capEnabled: true, capLimit: 2, capAiMinHits: 2 });
    const chat = [
        { is_user: true, mes: 'olderUserMention' },
        { is_user: false, mes: 'passerbyAI activeAI activeAI' },
        { is_user: true, mes: 'latestUserMention' },
    ];
    const es = [
        { world: 'b', uid: 1, key: ['passerbyAI'] },         // 1 AI hit -> blocked, must NOT steal a cap slot
        { world: 'b', uid: 2, key: ['activeAI'] },           // 2 AI hits -> eligible
        { world: 'b', uid: 3, key: ['olderUserMention'] },   // 1 older user hit -> exempt from AI threshold
        { world: 'b', uid: 4, key: ['latestUserMention'] },  // 1 latest user hit -> exempt & top tier
        { world: 'b', uid: 5, key: ['nonChatMacro'] },       // 0 chat hits (e.g. description/macro) -> exempt from AI threshold, tier 2
    ];
    // Blocked: uid 1 (AI 1 hit). Kept (limit 2): uid 4 (latest user), uid 2 (2 hits > 1 older user). Remaining eligible victims: uid 3, uid 5.
    assert.deepEqual(selectGreenCapVictims(es, chat, cfg, { scanDepth: 5 }).map(e => e.uid), [1, 3, 5]);

    // Under high cap (limit 5), uid 1 is still blocked by AI threshold while uid 2/3/4/5 all pass.
    const highCap = settingsWithDefaults({ capEnabled: true, capLimit: 5, capAiMinHits: 2 });
    assert.deepEqual(selectGreenCapVictims(es, chat, highCap, { scanDepth: 5 }).map(e => e.uid), [1]);

    // Same-round `used` reservation is never revoked by AI threshold.
    assert.deepEqual(selectGreenCapVictims(es, chat, highCap, { scanDepth: 5 }, new Set([entryKey('b', 1)])).map(e => e.uid), []);
});
