/* Character Sheet on Supabase: load/save the sheet, portrait in storage, session seat, CM's BGM. */
(function () {
  'use strict';
  var sb = SP.sb;
  var JOIN_ERR = {
    BAD_CODE: ['รหัสต้องเป็นรูปแบบ SP-XXXX (ตัวอักษรหรือตัวเลข 4 ตัว)', 'Codes look like SP-XXXX'],
    SESSION_NOT_FOUND: ['ไม่พบ session นี้ ลองขอรหัสใหม่จาก CM', 'No session with that code.'],
    SESSION_ENDED: ['Session นี้จบไปแล้ว รหัสใช้ไม่ได้อีก', 'That session has ended.'],
    SESSION_FULL: ['Session นี้ที่นั่งเต็มแล้ว', 'That session is full.'],
    OWN_SESSION: ['นี่คือ session ของคุณเอง (ในฐานะ CM)', 'That is your own session (as CM).'],
    CHARACTER_SEATED: ['ตัวละครนี้อยู่ใน session อื่นอยู่แล้ว ใช้ตัวละครอื่นเข้าร่วม หรือออกจาก session เดิมก่อน', 'This character already sits in another session. Use another character, or leave that session first.']
  };

  class Page extends Component {
    constructor(props) {
      super(props);
      var q = new URLSearchParams(location.search), id = q.get('id');
      // a new character starts from "new character" on My Characters, where the Faction is picked
      if (!id && ['shifter', 'cpd', 'outlaw', 'synth'].indexOf(q.get('factor')) < 0) location.replace('characters.html#new');
      Object.assign(this.state, { charId: id || null, row: null, seat: null, loading: !!id, whisperOn: false, wTargets: [], whispers: [],
        tbl: { joined: '', code: '', err: '', leaving: false, pending: '', other: null } });
    }

    async componentDidMount() {
      // the design's BroadcastChannel demo is replaced by Supabase realtime here
      var me = await SP.requireUser('characters.html');
      if (!me) return;
      this.setState({ user: me.user, profile: me.profile, role: me.profile.role });
      // only Shifters and Norms for now (site admins excepted): a new sheet for another Faction goes back to Shifter
      if (!this.state.charId && ['shifter', 'outlaw'].indexOf(new URLSearchParams(location.search).get('factor')) < 0) {
        var adm = await sb.rpc('am_i_admin');
        if (adm.data !== true) { location.replace('character.html?factor=shifter'); return; }
      }
      window.addEventListener('beforeunload', (e) => { if (this.state.dirty) { e.preventDefault(); e.returnValue = ''; } });
      if (this.state.charId) await this.loadChar();
      await this.loadSeat();
    }
    componentWillUnmount() { this.unsub(); if (this._bgm) this._bgm.close(); }

    th() { return this.state.lang !== 'en'; }
    // Faction, Division and stats lock only while the CM has the session running (not on joining, not while paused)
    inPlay(seat) { seat = seat === undefined ? this.state.seat : seat; return !!(seat && seat.sessions && seat.sessions.status === 'live'); }
    // Over Limit marks clear once this character's session is between plays or ended (or it sits in no session)
    overClearOk() { var seat = this.state.seat; if (!seat || !this.state.charId || seat.character_id !== this.state.charId || !seat.sessions) return true; var st = seat.sessions.status; return st === 'idle' || st === 'ended'; }
    factorLocked() { var seat = this.state.seat; return !!(seat && this.state.charId && seat.character_id === this.state.charId && this.inPlay(seat)); }
    /* the picture the CM has up for this sheet's session (sessions.scene, kept fresh by realtime) */
    sceneNow() {
      var seat = this.state.seat;
      return seat && seat.character_id === this.state.charId && this.state.charId && seat.sessions ? seat.sessions.scene || null : null;
    }
    encounterNow() {
      var seat = this.state.seat;
      return seat && seat.character_id === this.state.charId && this.state.charId && seat.sessions ? SP.encounterList(seat.sessions.encounter) : [];
    }
    say(th, en) { this.setState({ msg: this.th() ? th : en }); }

    async loadChar() {
      var r = await sb.from('characters').select('*').eq('id', this.state.charId).single();
      if (r.error) { location.replace('characters.html'); return; }
      var s = mergeInv(Object.assign(initialSheet(), r.data.sheet || {}, {
        name: r.data.name, factor: r.data.factor,
        portrait: r.data.portrait_path ? SP.imageUrl(r.data.portrait_path) : ''
      }));
      this.setState({ row: r.data, s: s, loading: false, dirty: false, savedAt: new Date(r.data.updated_at).getTime() });
    }

    async loadSeat() {
      // a player may sit in one campaign and one one-shot at a time; this sheet cares about its own seat
      var m = await sb.from('session_members').select('session_id, character_id, format, sessions(id, name, invite_code, status, bgm, format, scene, level, encounter, turn, round, turn_order, play_count, turn_based), characters(name)').eq('user_id', this.state.profile.id);
      var seats = (m.data || []).filter(function (x) { return x.sessions; });
      var seat = seats.find((x) => x.character_id === this.state.charId) || null;
      // the stat lock follows the started session (the server sets it): mirror it without marking the sheet dirty
      if (this.state.s && !!this.state.s.statLock !== this.inPlay(seat)) this.setState({ s: Object.assign({}, this.state.s, { statLock: this.inPlay(seat) }) });
      if (!seat && (this.state.clues || []).length) this.setState({ clues: [], clueOpen: false, clueAt: null });
      if (!seat) this.setState({ whisperOn: false, wOpen: false, whispers: [], wTargets: [] });
      this.setState({ seats: seats, seat: seat, conflict: null, tbl: Object.assign({}, this.state.tbl, {
        joined: seat ? seat.sessions.invite_code : '', other: null, pending: '', leaving: false
      }) });
      this.unsub();
      if (seat) this.subscribe(seat.sessions);
    }

    /* private messages between tablemates: both directions, oldest first */
    wRow(w) {
      var mine = w.from_user === this.state.profile.id;
      return { id: w.id, mine: mine, who: (mine ? w.to_name : w.from_name) || '?', body: w.body, at: new Date(w.created_at).getTime(), seen: true };
    }
    async loadWhispers(sid) {
      this.loadWhisperTargets(sid);
      var r = await sb.from('session_whispers').select('id, from_user, to_user, from_name, to_name, from_char, body, created_at').eq('session_id', sid).order('created_at', { ascending: true }).limit(200);
      if (r.error) return;
      // a message sent to everyone is one row per player (same sender, body and time): show it once
      var rows = [], seen = {};
      (r.data || []).forEach((w) => {
        var mine = w.from_user === this.state.profile.id, k = mine ? w.created_at + '|' + w.body : null;
        if (k && seen[k]) { seen[k].who += ', ' + (w.to_name || '?'); return; }
        var row = this.wRow(w); rows.push(row); if (k) seen[k] = row;
      });
      this.setState({ whisperOn: true, whispers: rows });
    }
    async loadWhisperTargets(sid) {
      var r = await sb.rpc('whisper_targets', { p_session: sid });
      if (r.error) return;
      this.setState({ wTargets: (r.data || []).filter((x) => x.character_id !== this.state.charId).map((x) => ({ id: x.character_id, name: x.name })) });
    }
    wOpened() { if (this.state.seat) this.loadWhisperTargets(this.state.seat.session_id); }
    async sendWhisper(toId, toName, body) {
      var th = this.state.lang !== 'en', seat = this.state.seat;
      if (!seat || this.state.wBusy) return;
      this.setState({ wBusy: true, wErr: '' });
      var all = toId === '*';
      var r = all ? await sb.rpc('send_whisper_all', { p_session: seat.session_id, p_body: body }) : await sb.rpc('send_whisper', { p_session: seat.session_id, p_to_character: toId, p_body: body });
      if (r.error) {
        var m = r.error.message || '';
        var msg = /TARGET_NOT_SEATED/.test(m) ? (th ? 'ผู้เล่นคนนี้ไม่ได้อยู่ใน session แล้ว' : 'That player has left the session')
          : /SESSION_ENDED/.test(m) ? (th ? 'session นี้จบแล้ว' : 'This session has ended')
          : /TOO_FAST/.test(m) ? (th ? 'ส่งถี่เกินไป รอสักครู่แล้วลองใหม่' : 'Too many messages; wait a moment')
          : SP.err(r.error, th);
        this.setState({ wBusy: false, wErr: msg });
        if (/TARGET_NOT_SEATED/.test(m)) this.loadWhisperTargets(seat.session_id);
        return;
      }
      var row = { id: all ? 'all-' + Date.now() : r.data, mine: true, who: all ? (th ? 'ทุกคน' : 'everyone') : toName, body: body, at: Date.now(), seen: true };
      this.setState({ wBusy: false, wText: '', wTo: toId, whispers: (this.state.whispers || []).filter((x) => x.id !== r.data).concat([row]) });
      this.wScroll();
    }
    /* clues already sent to this player in this session (seen before) */
    async loadClues(sid) {
      var r = await sb.from('session_clues').select('id, body, image_url, created_at').eq('session_id', sid).eq('to_user', this.state.profile.id).order('created_at', { ascending: true }).limit(100);
      if (r.error) return;
      this.setState({ clues: (r.data || []).map((c) => ({ id: c.id, text: c.body || '', img: c.image_url || '', at: new Date(c.created_at).getTime(), seen: true })), clueAt: null });
    }
    subscribe(sess) {
      if (sess.bgm) this.onBgm(Object.assign({ type: 'state' }, sess.bgm));
      this._turnKey = sess.turn + ':' + sess.round;
      this._turnWho = ((sess.turn_order || [])[sess.turn || 0] || {}).id || null;
      // opened the sheet during this character's turn: a Fainted check not yet rolled for this turn comes up now
      if (this._turnWho && this._turnWho === this.state.charId && sess.turn_based !== false) setTimeout(() => this.turnStart(sess.id + ':' + this._turnKey), 1200);
      this.loadClues(sess.id);
      this.loadWhispers(sess.id);
      this._ch = sb.channel('sheet-' + sess.id)
        // a private message from a tablemate: a dot on the button, or straight into the open thread
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'session_whispers', filter: 'to_user=eq.' + this.state.profile.id }, (p) => {
          var w = p.new;
          if (!w || w.session_id !== sess.id) return;
          if ((this.state.whispers || []).some((x) => x.id === w.id)) return;
          this.setState({ whispers: (this.state.whispers || []).concat([Object.assign(this.wRow(w), { seen: !!this.state.wOpen })]), wTo: this.state.wText ? this.state.wTo : w.from_char });
          if (this.state.wOpen) this.wScroll();
          this.loadWhisperTargets(sess.id);
        })
        // a clue the CM sent to this player alone: it opens straight away
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'session_clues', filter: 'to_user=eq.' + this.state.profile.id }, (p) => {
          var c = p.new;
          if (!c || c.session_id !== sess.id) return;
          var list = (this.state.clues || []).filter((x) => x.id !== c.id).concat([{ id: c.id, text: c.body || '', img: c.image_url || '', at: new Date(c.created_at).getTime(), seen: false }]);
          this.setState({ clues: list, clueOpen: true, clueAt: list.length - 1 });
        })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'sessions', filter: 'id=eq.' + sess.id }, (p) => {
          var row = p.new || {};
          this.setState({ seat: Object.assign({}, this.state.seat, { sessions: Object.assign({}, this.state.seat.sessions, row) }) });
          // the CM started / paused / stopped the session: the stat lock follows
          if ('status' in row && this.state.s && !!this.state.s.statLock !== this.inPlay()) this.setState({ s: Object.assign({}, this.state.s, { statLock: this.inPlay() }) });
          if (row.bgm) this.onBgm(Object.assign({ type: 'state' }, row.bgm));
          // the CM moved the turn on: Surge Energy boosts end
          if ('turn' in row) {
            var tk = row.turn + ':' + row.round;
            // the turn order was rearranged: same character, same round, only its slot moved, so the turn hasn't ended
            var ssNow = Object.assign({}, this.state.seat.sessions, row), whoNow = ((ssNow.turn_order || [])[row.turn || 0] || {}).id || null;
            if (tk !== this._turnKey && whoNow === this._turnWho && String(row.round) === String(this._turnKey).split(':')[1]) this._turnKey = tk;
            if (tk !== this._turnKey) {
              // the CM moved on from this character's turn: Fever / Bleeding bite now (unless this sheet already ended it)
              var ss = Object.assign({}, this.state.seat.sessions, row);
              if (this._turnWho && this._turnWho === this.state.charId && !this._selfEnded && ss.turn_based !== false) this.turnEndEffects();
              this._selfEnded = false;
              this._turnWho = ((ss.turn_order || [])[row.turn || 0] || {}).id || null;
              // this character's turn begins: Fainted rolls Sense first
              if (this._turnWho && this._turnWho === this.state.charId && ss.turn_based !== false) setTimeout(() => this.turnStart(ss.id + ':' + tk), 600);
            }
            if (tk !== this._turnKey) { this._turnKey = tk; if (this.state.s.boost && this.state.s.boost.kind) { var was = this.state.dirty; this.upd({ boost: null }); this.rollSaved({ boost: null }, was); } }
          }
        })
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'session_members' }, () => this.loadSeat())
        // other people's rolls at this table tumble on this sheet too
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'session_events', filter: 'session_id=eq.' + sess.id }, (p) => {
          var ev = p.new;
          if (ev && ev.kind === 'roll' && ev.actor_id !== this.state.profile.id && window.SPDice) window.SPDice.show(ev.payload, this.th(), { pos: 'tr' });
        });
      this._ch.subscribe();
      this._presence = sb.channel('presence-' + sess.id, { config: { presence: { key: this.state.profile.id } } });
      this._presence.subscribe((st) => { if (st === 'SUBSCRIBED') this._presence.track({ character_id: this.state.charId }); });
    }
    unsub() {
      if (this._ch) { sb.removeChannel(this._ch); this._ch = null; }
      if (this._presence) { sb.removeChannel(this._presence); this._presence = null; }
    }

    isRoleplay() {
      var seat = this.state.seat, id = this.state.charId;
      return !!(seat && id && seat.character_id === id && seat.sessions && seat.sessions.turn_based === false);
    }
    /* which play of which session this sheet is in: a COMA from an earlier play can be woken from */
    sessionMark() {
      var seat = this.state.seat, id = this.state.charId;
      if (!seat || !id || seat.character_id !== id || !seat.sessions || seat.sessions.status !== 'live') return 'offline';
      return seat.session_id + ':' + (seat.sessions.play_count || 0);
    }
    /* whose turn it is at this sheet's table */
    turnState(th) {
      var seat = this.state.seat, id = this.state.charId;
      if (!seat || !id || seat.character_id !== id || !seat.sessions) return { off: false, mine: false, info: th ? 'ยังไม่ได้อยู่ใน session · กดเพื่อล้างบัฟ SE' : 'Not at a table · clears SE boosts' };
      var ss = seat.sessions, order = ss.turn_order || [], cur = order[ss.turn || 0];
      if (!order.length) return { off: false, mine: false, info: th ? 'CM ยังไม่ได้จัดลำดับเทิร์น' : 'No turn order yet' };
      var mine = !!cur && cur.id === id;
      return { off: !mine, mine: mine, info: mine ? (th ? '▶ ถึงเทิร์นคุณแล้ว (รอบ ' + (ss.round || 1) + ')' : '▶ Your turn (round ' + (ss.round || 1) + ')') : (th ? 'ยังไม่ถึงเทิร์นคุณ' : 'Not your turn yet') };
    }
    /* the table's turn order for the sheet: player characters by name (others from the whisper list), NPCs only as "NPC" */
    turnList(th) {
      var seat = this.state.seat, id = this.state.charId;
      if (!seat || !id || seat.character_id !== id || !seat.sessions) return [];
      var ss = seat.sessions, order = ss.turn_order || [], cur = ss.turn || 0, names = {};
      (this.state.wTargets || []).forEach(function (x) { names[x.id] = x.name; });
      var missing = false;
      var rows = order.map(function (o, i) {
        if (o.kind !== 'pc') return { id: o.id, name: 'NPC', npc: true, cur: i === cur };
        var mine = o.id === id, nm = mine ? (this.state.s.name || '').trim() || (th ? 'ตัวละครของคุณ' : 'Your character') : names[o.id];
        if (!nm) { missing = true; nm = th ? 'ผู้เล่น' : 'Player'; }
        return { id: o.id, name: nm, mine: mine, cur: i === cur };
      }, this);
      // someone joined since the names were loaded
      if (missing && !this._namesAsked) { this._namesAsked = true; this.loadWhisperTargets(seat.session_id).then(() => { setTimeout(() => { this._namesAsked = false; }, 5000); }); }
      return rows;
    }
    async moveTurn(cid, dir) {
      var seat = this.state.seat;
      if (!seat || this.state.turnBusy) return;
      this.setState({ turnBusy: true });
      var r = await sb.rpc('move_turn', { p_session: seat.session_id, p_character: cid, p_dir: dir });
      if (r.error) return this.setState({ turnBusy: false, msg: SP.err(r.error, this.th()) });
      var row = { turn_order: r.data.turn_order, turn: r.data.turn };
      this.setState({ turnBusy: false, seat: Object.assign({}, this.state.seat, { sessions: Object.assign({}, this.state.seat.sessions, row) }) });
    }
    async turnEnd() {
      var seat = this.state.seat, id = this.state.charId;
      if (!seat || !id || seat.character_id !== id || !this.turnState(this.th()).mine) return;
      this._selfEnded = true;
      var r = await sb.rpc('end_my_turn', { p_session: seat.session_id, p_character: id });
      if (r.error) this._selfEnded = false;
      if (r.error) return this.setState({ msg: SP.err(r.error, this.th()) });
      this.setState({ seat: Object.assign({}, this.state.seat, { sessions: Object.assign({}, this.state.seat.sessions, r.data) }) });
    }

    /* at a table, every change is written to the saved sheet a moment later, so the CM Monitor always shows what the player sees
       (off the table the sheet still waits for the save button) */
    upd(patch) {
      super.upd(patch);
      var seat = this.state.seat, id = this.state.charId;
      if (!seat || !id || seat.character_id !== id) return;
      clearTimeout(this._autoT);
      this._autoT = setTimeout(() => { this._rollQ = (this._rollQ || Promise.resolve()).then(() => this.syncNow()); }, this.inPlay() ? 250 : 1200); // live session: near-instant on the CM Monitor
    }
    async syncNow() {
      var id = this.state.charId, s = this.state.s, name = (s.name || '').trim();
      if (!id || !name || !this.state.dirty) return;
      var sheet = Object.assign({}, s); delete sheet.portrait;
      var r = await sb.from('characters').update({ name: name.slice(0, 60), sheet: sheet }).eq('id', id).select().single();
      if (r.error) return this.setState({ msg: SP.err(r.error, this.th()) });
      var st = { row: r.data, savedAt: Date.now() };
      if (this.state.s === s) st.dirty = false; // nothing new was typed while it saved
      this.setState(st);
    }

    /* Exhaustion / Surge Energy / Advance pts changed by a roll: write just those into the saved sheet so the CM Monitor updates now */
    rollSaved(patch, wasDirty) {
      // one at a time, so a later write never starts from a sheet missing the earlier one
      this._rollQ = (this._rollQ || Promise.resolve()).then(() => this.rollWrite(patch, wasDirty));
    }
    async rollWrite(patch, wasDirty) {
      var row = this.state.row;
      if (!this.state.charId || !row || !patch) return;
      var sheet = Object.assign({}, row.sheet || {}, patch);
      var r = await sb.from('characters').update({ sheet: sheet }).eq('id', this.state.charId).select().single();
      if (r.error) return this.setState({ msg: SP.err(r.error, this.th()) });
      var st = { row: Object.assign({}, row, r.data) };
      if (!wasDirty) st.dirty = false;
      this.setState(st);
    }

    /* a roll goes to the session this sheet sits in; off the table it stays on this screen */
    /* the server rolls the faces and, when this sheet sits at a table, writes the roll to that session */
    diceRoller() {
      return async (sizes, cosmic, meta) => {
        var seat = this.state.seat, id = this.state.charId || null;
        var sid = seat && id && seat.character_id === id ? seat.session_id : null;
        var r = await sb.rpc('roll_dice', { p_session: sid, p_character: id, p_sizes: sizes, p_cosmic: cosmic, p_meta: meta });
        if (r.error) throw new Error(SP.err(r.error, this.th()));
        return r.data;
      };
    }
    /* Advance pts after a server roll: the server checks the moves against its own faces */
    dicePost(roll) {
      if (!roll || roll.ph !== 'adj' || !roll.rid) return;
      sb.rpc('roll_adjust', { p_roll: roll.rid, p_moves: roll.mv || [] })
        .then((r) => { if (r.error) this.setState({ msg: SP.err(r.error, this.th()) }); });
    }

    async save() {
      var th = this.th();
      var s = this.state.s;
      var name = (s.name || '').trim();
      if (!name) return this.say('ใส่ชื่อตัวละครก่อนบันทึก', 'Give your character a name before saving');
      this.say('กำลังบันทึก…', 'Saving…');
      var sheet = Object.assign({}, s); delete sheet.portrait;
      var fields = { name: name.slice(0, 60), factor: s.factor, sheet: sheet };
      var id = this.state.charId, r;
      if (id) r = await sb.from('characters').update(fields).eq('id', id).select().single();
      else r = await sb.from('characters').insert(fields).select().single();
      if (r.error) return this.setState({ msg: SP.err(r.error, th) });
      var row = r.data; id = row.id;
      // portrait: upload a freshly picked one, or drop a removed one
      try {
        if (s.portrait && s.portrait.indexOf('data:') === 0) {
          var path = await SP.uploadImage(SP.dataUrlBlob(s.portrait), id);
          var u = await sb.from('characters').update({ portrait_path: path }).eq('id', id).select().single();
          if (!u.error) row = u.data;
        } else if (!s.portrait && row.portrait_path) {
          await sb.storage.from('portraits').remove([row.portrait_path.split('?')[0]]);
          var u2 = await sb.from('characters').update({ portrait_path: null }).eq('id', id).select().single();
          if (!u2.error) row = u2.data;
        }
      } catch (e) { this.setState({ msg: SP.imageErr(e, th) }); }
      if (!this.state.charId) history.replaceState(null, '', 'character.html?id=' + id);
      this.setState({ charId: id, row: row, dirty: false, savedAt: Date.now(),
        s: Object.assign({}, s, { portrait: row.portrait_path ? SP.imageUrl(row.portrait_path) : '' }),
        msg: th ? 'บันทึก ' + name + ' แล้ว' : name + ' saved' });
    }

    async join(code, move) {
      var th = this.th();
      if (!this.state.charId) return this.setState({ tbl: Object.assign({}, this.state.tbl, { err: th ? 'บันทึกตัวละครก่อน แล้วค่อยเข้าร่วม session' : 'Save the character before joining a session.' }) });
      var r = await sb.rpc('join_session', { p_code: code, p_character: this.state.charId, p_move: !!move });
      if (r.error) {
        var m = String(r.error.message);
        if (m.indexOf('ALREADY_SEATED') !== -1) {
          var sid = (m.split('ALREADY_SEATED:')[1] || '').trim().slice(0, 36);
          var hit = (this.state.seats || []).find((x) => x.session_id === sid) || null;
          return this.setState({ conflict: hit, tbl: Object.assign({}, this.state.tbl, { pending: code, err: '' }) });
        }
        var txt = SP.err(r.error, th);
        for (var k in JOIN_ERR) if (m.indexOf(k) !== -1) txt = JOIN_ERR[k][th ? 0 : 1];
        return this.setState({ tbl: Object.assign({}, this.state.tbl, { err: txt, pending: '' }) });
      }
      this.setState({ tbl: Object.assign({}, this.state.tbl, { code: '', err: '' }) });
      await this.loadSeat();
    }

    renderVals() {
      // the design's renderVals looks seated codes up in its demo table list; hand it a blank seat and fill the real one below
      var realTbl = this.state.tbl, v;
      this.state.tbl = Object.assign({}, realTbl, { joined: '' });
      try { v = super.renderVals(); } finally { this.state.tbl = realTbl; }
      var th = this.th();
      var L = function (a, b) { return th ? a : b; };
      SP.menuVals(this, v);
      var seat = this.state.seat, tbl = this.state.tbl;
      var mine = !!(seat && seat.character_id === this.state.charId && this.state.charId);
      var sess = mine ? seat.sessions : null;
      var live = sess && sess.status === 'live';
      var other = tbl.pending ? this.state.conflict : null;
      v.tb = Object.assign({}, v.tb, {
        out: !mine && !tbl.pending, live: mine, conflict: !!tbl.pending,
        accent: mine ? (live ? '#4ADE80' : '#FFD400') : tbl.pending ? '#FFD400' : '#3A3655',
        hasOther: false,
        otherNote: other ? L('บัญชีนี้อยู่ที่ session ' + other.sessions.name + ' กับ ' + (other.characters ? other.characters.name : '?') + ' แล้ว (1 บัญชีเล่นได้ทีละ 1 session)', 'Your account is already at ' + other.sessions.name + ' with ' + (other.characters ? other.characters.name : '?') + ' (one session per account).') : '',
        join: (e) => { if (e && e.preventDefault) e.preventDefault(); this.join(String(tbl.code || '').trim().toUpperCase(), false); },
        conflictBody: other && tbl.pending ? L((other.characters ? other.characters.name : '?') + ' อยู่ที่ session ' + other.sessions.name + ' ถ้าย้าย จะออกจาก session เดิม แล้วตัวละครนี้เข้า ' + tbl.pending + ' แทน', (other.characters ? other.characters.name : '?') + ' is at ' + other.sessions.name + '. Moving takes them out and seats this character at ' + tbl.pending + '.') : tbl.pending ? L('บัญชีนี้อยู่ใน session ประเภทเดียวกันอยู่แล้ว ถ้าย้าย ตัวละครเดิมจะออกจาก session นั้น แล้วตัวละครนี้เข้า ' + tbl.pending + ' แทน', 'Your account already sits in a session of this kind. Moving takes that character out and seats this one at ' + tbl.pending + '.') : '',
        doMove: () => this.join(tbl.pending, true),
        turnShow: !!(mine && live) && !this.isRoleplay(),
        stColor: live ? '#4ADE80' : '#FFD400',
        stLabel: live ? 'LIVE' : sess && sess.status === 'ended' ? 'ENDED' : L('รอ CM เริ่ม SESSION', 'WAITING FOR CM'),
        joinedCode: sess ? sess.invite_code : '',
        tableName: sess ? L('Session: ', 'SESSION: ') + sess.name : '',
        hasLv: !!(sess && sess.level), lv: sess && sess.level ? sess.level : '',
        liveText: live ? L('ทุกครั้งที่กดบันทึก CM จะเห็นการเปลี่ยนแปลงทันที', 'Every save reaches your CM instantly.') : L('เข้า session แล้ว CM จะเห็นตัวละครนี้เมื่อเริ่ม session', 'You\'re seated. Your CM sees this sheet once the session starts.'),
        doLeave: async () => {
          var r = await sb.rpc('leave_session', { p_session: sess ? sess.id : null });
          if (r.error) return this.setState({ msg: SP.err(r.error, th) });
          if (this._bgm) this._bgm.stopAll();
          this.setState({ bgmOn: false });
          await this.loadSeat();
        }
      });
      v.bgmShow = mine;
      v.saveChar = () => this.save();
      v.savePdf = () => window.print();
      // renamed injuries: files written before the rename still say Poisoned
      var INJ_RENAMED = { Poisoned: 'Fever' };
      var fixInj = (inj) => {
        var out = Object.assign({}, inj || {});
        Object.keys(INJ_RENAMED).forEach(function (old) { if (old in out) { if (!(INJ_RENAMED[old] in out) || out[old]) out[INJ_RENAMED[old]] = out[old]; delete out[old]; } });
        return out;
      };
      v.exportJson = () => {
        var s = Object.assign({}, this.state.s, { inj: fixInj(this.state.s.inj) }); delete s.portrait;
        SP.download(((s.name || 'character').trim() || 'character') + '.json', s);
      };
      v.importJson = () => SP.pickJson().then((data) => {
        if (!data || typeof data !== 'object') throw new Error('bad');
        var s = mergeInv(Object.assign(initialSheet(), data, { portrait: this.state.s.portrait }));
        s.inj = fixInj(s.inj);
        // the Faction is set when the character is created: a file from another Faction can't be loaded into this sheet
        if (data.factor && data.factor !== this.state.s.factor) throw new Error('FACTION');
        s.factor = this.state.s.factor;
        if (this.factorLocked() && s.factor === 'cpd') s.traitName = this.state.s.traitName;
        this.setState({ s: s, dirty: true, msg: L('นำเข้าแล้ว กด "บันทึกตัวละคร" เพื่อเก็บลงบัญชี', 'Imported. Press "Save character" to keep it.') });
      }).catch((e) => { if (e && e.message === 'FACTION') this.setState({ msg: L('ไฟล์นี้เป็นตัวละครคนละ Faction นำเข้าใบนี้ไม่ได้ (Faction ล็อกไว้ตั้งแต่สร้างตัวละคร)', 'That file is a character from another Faction, so it can\'t go into this sheet (the Faction is set when the character is created).') }); else if (e && e.message !== 'NONE') this.setState({ msg: L('อ่านไฟล์นี้ไม่ได้ ต้องเป็น .json ที่ Export จากใบตัวละคร', 'Couldn\'t read that file; use a .json exported from a sheet.') }); });
      if (this.state.loading) v.saveStatus = L('กำลังโหลด…', 'Loading…');
      return v;
    }
  }
  Page.pageKind = 'Character';
  DC.mount(Page, document.getElementById('app'));
})();
