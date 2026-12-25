/**
 * 재택의료 사회복지 방문상담 체크리스트 — Google Apps Script 서버 코드
 *
 * ▶ 휴대폰 화면(Index.html)은 GitHub에서 자동으로 불러옵니다.
 *   그래서 화면·항목을 고칠 때는 다시 배포할 필요가 없고, 앱 주소도 바뀌지 않습니다.
 *   (GitHub를 못 읽을 때만 이 프로젝트 안의 Index 파일을 대신 씁니다)
 *
 * 휴대폰에서 체크한 상담 내용을 받아
 *   1) [저장] 시 구글 시트(방문기록)에 '임시저장'으로 기록하고
 *   2) [전송] 시 같은 줄을 '전송완료'로 바꾸고, 방문 건마다 구글 문서 「방문기록지_환자명_작성자_날짜」를
 *      지정한 드라이브 폴더 안의 작성자별/월별 폴더(예: 김민정/2026-10)에 만듭니다.
 *
 * 설치 방법은 같은 폴더의 README.md를 보세요.
 */

const APP_TITLE = '재택의료 사회복지 상담기록';
const APP_VERSION = '2026-12-25c'; // 서버 코드 버전 (휴대폰 화면 아래에 표시)
// 휴대폰 화면을 불러올 주소 (GitHub main의 home-visit/Index.html)
const HTML_URL = 'https://raw.githubusercontent.com/bcmedcoophome-cyber/-2026/refs/heads/main/home-visit/Index.html';
const HTML_CACHE_SECONDS = 300; // 5분마다 GitHub에서 새로 읽음
// 방문기록지를 저장할 구글 드라이브 폴더 (「환자별 방문기록지 (사회복지)」)
// 폴더 주소 https://drive.google.com/drive/folders/ 뒤의 ID 부분입니다.
const TARGET_FOLDER_ID = '1LA6KMNOLoPhVf8H1qza6v6voN-U-PfeG';
const FOLDER_NAME = '재택의료 상담기록'; // TARGET_FOLDER_ID를 비워두면 이 이름으로 새 폴더를 만듦
const SHEET_FILE_NAME = '재택의료 방문상담 기록부';
const SHEET_NAME = '방문기록';
const BASE_HEADERS = ['기록ID', '전송시각', '작성자', '구글계정', '상태'];
const STATUS_HEADER = '상태';
const STATUS_DRAFT = '임시저장';
const STATUS_SENT = '전송완료';
const LINK_HEADER = '방문기록지';
const DOC_TITLE = '재택의료 방문기록지';
const CREATE_DOC = true; // 방문 건별 방문기록지(구글 문서)가 필요 없으면 false

function doGet(e) {
  const fresh = e && e.parameter && e.parameter.fresh;
  // 앱 주소 끝에 ?v=nurse → 간호사용 화면 (동의서·자료등록 탭만)
  const nurse = !!(e && e.parameter && e.parameter.v === 'nurse');
  const html = loadHtml_(!!fresh);
  return HtmlService.createHtmlOutput(nurse ? html.replace('<body>', '<body data-view="nurse">') : html)
    .setTitle(nurse ? '재택의료 동의서·자료등록' : APP_TITLE)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
}

/** GitHub의 최신 화면을 읽음 (5분 저장). 실패하면 프로젝트 안의 Index 파일 */
function loadHtml_(fresh) {
  const cache = CacheService.getScriptCache();
  if (!fresh) {
    const hit = getCachedHtml_(cache);
    if (hit) return hit;
  }
  try {
    const res = UrlFetchApp.fetch(HTML_URL, { muteHttpExceptions: true, followRedirects: true });
    const html = res.getResponseCode() === 200 ? res.getContentText('UTF-8') : '';
    if (isWholeHtml_(html)) {
      putCachedHtml_(cache, html);
      return html;
    }
  } catch (err) { /* 아래 예비 화면 사용 */ }
  return HtmlService.createHtmlOutputFromFile('Index').getContent();
}

/** 화면 파일이 끝까지 온전히 있는지 확인 */
function isWholeHtml_(html) {
  return !!html && html.indexOf('google.script.run') > 0 && /<\/script>\s*<\/body>\s*<\/html>\s*$/.test(html);
}

/* 캐시 한 칸은 100KB까지라 화면을 나눠 저장 (한글은 한 글자 3바이트라 30,000자씩) */
const HTML_CHUNK = 30000;
function putCachedHtml_(cache, html) {
  try {
    const parts = {};
    let n = 0;
    for (let i = 0; i < html.length; i += HTML_CHUNK) parts['html_' + n++] = html.slice(i, i + HTML_CHUNK);
    parts['html_n'] = String(n);
    cache.putAll(parts, HTML_CACHE_SECONDS);
  } catch (err) { /* 저장 못 해도 화면은 그대로 보여 줌 */ }
}
function getCachedHtml_(cache) {
  try {
    const n = Number(cache.get('html_n') || 0);
    if (!n) return '';
    const keys = [];
    for (let i = 0; i < n; i++) keys.push('html_' + i);
    const got = cache.getAll(keys);
    if (keys.some(k => !got[k])) return '';
    const html = keys.map(k => got[k]).join('');
    // 잘리거나 섞인 화면은 쓰지 않음 (탭 글자만 보이고 아무것도 안 눌리는 문제 방지)
    return isWholeHtml_(html) ? html : '';
  } catch (err) { return ''; }
}

/** 처음 한 번 편집기에서 실행: 권한 승인 + 드라이브 폴더/시트 생성 */
function setup() {
  ownerOnly_();
  const { folder, ss } = ensureStorage_();
  Logger.log('저장 폴더: ' + folder.getUrl());
  Logger.log('기록 시트: ' + ss.getUrl());
  const code = UrlFetchApp.fetch(HTML_URL, { muteHttpExceptions: true }).getResponseCode();
  Logger.log(code === 200 ? '화면: GitHub에서 불러옴' : '화면: GitHub 읽기 실패(' + code + ') → 프로젝트 안 Index 파일 사용');
  const admin = ensureAdmin_();
  if (admin) Logger.log('★ 관리자 계정을 만들었습니다 → 아이디: ' + ADMIN_ID + ' / 비밀번호: ' + admin + '  (앱에서 로그인한 뒤 바로 바꾸세요)');
  else Logger.log('로그인 계정: ' + usersGet_().map(u => u.name + (u.role === 'admin' ? '(관리자)' : '') + (u.active ? '' : '(중지)')).join(', '));
  CacheService.getScriptCache().remove(INTAKE_CACHE_KEY);
  const people = getCalendarPeople_().people;
  Logger.log('「신규방문접수」 시트에서 읽은 어르신: ' + people.length + '명 (예: ' + people.slice(-5).map(p => p.name + ' ' + p.birth).join(', ') + ')');
}

/* =====================================================================
 *  구글 캘린더에서 어르신 정보 읽기 — 센터 계정(bcmedcoophome)에 보이는 캘린더 전체 (가족·공휴일·생일 캘린더 제외)
 *  - 제목  "15시 30분 홍길동(작업)" → 이름  (괄호가 없으면 장소가 적힌 일정에서만 "10시 홍길동 첫방문" → 홍길동)
 *  - 장소  → 주소
 *  - 설명  "연락처 : 010-…", "주민등록번호 : 450312-2……" → 연락처, 생년월일(번호 자체는 저장하지 않음),
 *          "L0012345678" → 장기요양인정번호
 * ===================================================================== */
const CAL_DAYS_BACK = 400;   // 지난 일정 며칠까지
const CAL_DAYS_AHEAD = 90;   // 앞으로의 일정 며칠까지
const CAL_CACHE_KEY = 'calPeople';
const CAL_CACHE_SECONDS = 30 * 60;
const CAL_SKIP = /^가족$|공휴일|휴일|생일|기념일|holiday|birthday|contacts/i; // 읽지 않을 캘린더 이름
/** 읽을 캘린더: 센터 계정에 보이는 캘린더 전체 (위 CAL_SKIP 이름 제외) */
function calendarsToRead_() {
  return CalendarApp.getAllCalendars().filter(cal => !CAL_SKIP.test(cal.getName()));
}
// 이름이 아닌 낱말 (제목에서 이름을 찾을 때 건너뜀)
const CAL_STOP = ['방문', '첫방문', '재방문', '정기', '정기방문', '수시', '수시방문', '상담', '진료', '간호', '작업', '치료',
  '작업치료', '회의', '교육', '점심', '출장', '휴가', '연차', '반차', '오전', '오후', '재택', '통합돌봄', '임종돌봄', '동행', '병원', '예정',
  '생년월일', '생일', '신규', '어르신', '대상자', '환자', '등본', '매주', '추가', '조합원', '요청', '처방', '주사', '수액', '영양제'];

/* =====================================================================
 *  어르신 정보: 센터 「신규방문접수」 시트의 「업무대장」 탭에서 읽기
 *  (캘린더 제목은 쓰는 방식이 제각각이라 접수 시트를 씀)
 *  열 이름으로 찾음: 이름 · 주민번호/생년월일 · 주소 · 보호자연락처 · 장기요양등급(L번호)
 *  주민번호는 생년월일 계산에만 쓰고 저장·전송하지 않음
 * ===================================================================== */
const INTAKE_SHEET_ID = '1Aq6A9QTGZmANd-Apn4fpeb6khOHgViOXUbQUXNfCVX4';
const INTAKE_TAB_GID = 2101033776;
const INTAKE_TAB_NAME = '업무대장';
// 같은 시트에서 함께 읽는 탭 (뒤에 읽는 탭의 값이 우선 → 업무대장을 마지막에 읽음)
const INTAKE_TAB_EXTRA = ['설문지 응답 시트1', '설문지 응답 시트2', '통합돌봄'];
const INTAKE_CACHE_KEY = 'intakePeople';
const INTAKE_CACHE_SECONDS = 5 * 60;

/** 화면이 부르는 이름은 그대로 (예전 화면과 호환) */
function getCalendarPeople_() {
  return getIntakePeople_();
}

function getIntakePeople_() {
  const cache = CacheService.getScriptCache();
  try { const hit = cache.get(INTAKE_CACHE_KEY); if (hit) return JSON.parse(hit); } catch (e) {}
  const ss = SpreadsheetApp.openById(INTAKE_SHEET_ID);
  const read = x => { try { return x.getDataRange().getDisplayValues(); } catch (e) { return null; } };
  const tabs = INTAKE_TAB_EXTRA.map(n => ss.getSheetByName(n)).filter(Boolean).map(read);
  const main = ss.getSheets().find(x => x.getSheetId() === INTAKE_TAB_GID) || ss.getSheetByName(INTAKE_TAB_NAME);
  if (main) tabs.push(read(main));
  if (!tabs.length) throw new Error('신규방문접수 시트에서 읽을 탭을 찾지 못했습니다.');
  const people = intakeRowsToPeople_.apply(null, tabs);
  const result = { people: people, at: new Date().toISOString() };
  try { cache.put(INTAKE_CACHE_KEY, JSON.stringify(result), INTAKE_CACHE_SECONDS); } catch (e) {}
  return result;
}

/** 시트 탭 값들(각 첫 줄 = 열 이름) → [{name, birth, addr, phone, ltcNo, grade}]
 *  업무대장: 이름 · 주민번호/생년월일 · 장기요양등급 · 주소 · 보호자연락처
 *  통합돌봄: 대상자 · 생년월일 · 장기요양(L번호) · 등급 · 연락처 · 주소 */
function intakeRowsToPeople_() {
  const map = {}, order = [];
  Array.prototype.slice.call(arguments).forEach(values => {
    if (!values || values.length < 2) return;
    const head = values[0].map(h => String(h).replace(/\s/g, ''));
    // 열 이름이 같으면 우선, 없으면 그 이름으로 시작하는 열 ("보호자연락처,성함(방문시…)")
    const col = names => {
      for (const n of names) { const i = head.indexOf(n); if (i >= 0) return i; }
      for (const n of names) { const i = head.findIndex(h => h.indexOf(n) === 0); if (i >= 0) return i; }
      return -1;
    };
    const cName = col(['이름', '대상자', '어르신이름', '이름(어르신명)', '환자명', '성명', '대상자명']);
    const cBirth = col(['주민번호/생년월일', '생년월일/주민번호', '생년월일', '주민번호']);
    const cBirth2 = head.indexOf('생년');
    const cAddr = col(['주소']);
    const cPhone = col(['보호자연락처', '연락처']);
    const cGrade = col(['장기요양등급', '등급']);
    if (cName < 0) return;
    for (let r = 1; r < values.length; r++) {
      const row = values[r].map(v => toHalfWidth_(v));
      const name = intakeName_(row[cName]);
      if (!name) continue;
      const birth = (cBirth >= 0 ? intakeBirth_(row[cBirth]) : '') || (cBirth2 >= 0 ? intakeBirth_(row[cBirth2]) : '');
      const p = { addr: cAddr >= 0 ? String(row[cAddr]).replace(/\s+/g, ' ').trim() : '',
        phone: cPhone >= 0 ? intakePhone_(row[cPhone]) : '', ltcNo: '', grade: cGrade >= 0 ? intakeGrade_(row[cGrade]) : '' };
      const ltc = row.join(' ').match(/L\s*-?\s*(\d{10})(?!\d)/);
      if (ltc) p.ltcNo = 'L' + ltc[1];
      const key = name + '|' + birth;
      if (!map[key]) { map[key] = { name: name, birth: birth, addr: '', phone: '', ltcNo: '', grade: '' }; order.push(key); }
      ['addr', 'phone', 'ltcNo', 'grade'].forEach(k => { if (p[k]) map[key][k] = p[k]; }); // 아래 줄(최근)이 우선
    }
  });
  // 생년월일 없는 줄은 같은 이름에 생년월일 있는 분이 한 분뿐이면 그분과 합침
  const list = order.map(k => map[k]);
  return list.filter(p => {
    if (p.birth) return true;
    const same = list.filter(q => q.name === p.name && q.birth);
    if (same.length !== 1) return true;
    ['addr', 'phone', 'ltcNo', 'grade'].forEach(k => { if (p[k] && !same[0][k]) same[0][k] = p[k]; });
    return false;
  });
}

/** 전각 숫자·기호(４, ／) → 보통 글자 */
function toHalfWidth_(v) {
  return String(v == null ? '' : v).replace(/[！-～]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
}

/** "4등급 L23…" → 4등급, "3" → 3등급, "인지지원", "진행중" → 신청중 */
function intakeGrade_(v) {
  const s = String(v || '').replace(/L\s*-?\s*\d{10}(-\d+)?/g, ' ');
  if (/인지/.test(s)) return '인지지원';
  if (/등급\s*외|기각/.test(s)) return '등급외';
  const m = s.match(/([1-5])\s*등급/) || s.replace(/\s/g, '').match(/^([1-5])$/);
  if (m) return m[1] + '등급';
  if (/신청|진행/.test(s)) return '신청중';
  return '';
}

/** "이한구B" → 이한구, "임헌차 " → 임헌차, "홍길동님" → 홍길동 */
function intakeName_(v) {
  const n = String(v || '').replace(/\([^)]*\)/g, '').replace(/[^가-힣]/g, '').replace(/님$/, '');
  return n.length >= 2 && n.length <= 5 ? n : '';
}

/** "521220", "500515-1221225", "1950-05-15", "1950. 5. 15" → YYYY-MM-DD */
function intakeBirth_(v) {
  const s = String(v || '');
  const pad = x => ('0' + x).slice(-2);
  const ok = (mo, d) => mo >= 1 && mo <= 12 && d >= 1 && d <= 31;
  let m = s.match(/(19\d{2}|20\d{2})\s*[년.\-\/]\s*(\d{1,2})\s*[월.\-\/]\s*(\d{1,2})/);
  if (m && ok(+m[2], +m[3])) return m[1] + '-' + pad(+m[2]) + '-' + pad(+m[3]);
  m = s.match(/(19\d{2}|20\d{2})(\d{2})(\d{2})(?!\d)/);
  if (m && ok(+m[2], +m[3])) return m[1] + '-' + m[2] + '-' + m[3];
  m = s.match(/(?:^|[^\d])(\d{2})(\d{2})(\d{2})(?:\s*-?\s*([1-8]))?/);
  if (m && ok(+m[2], +m[3])) {
    const century = m[4] && '3478'.indexOf(m[4]) >= 0 ? '20' : '19';
    return century + m[1] + '-' + m[2] + '-' + m[3];
  }
  return '';
}

/** "김덕심 01023970118" → 010-2397-0118 */
function intakePhone_(v) {
  const s = String(v || '');
  let m = s.match(/(01[016789])[-.\s)]*(\d{3,4})[-.\s]*(\d{4})/);
  if (m) return m[1] + '-' + m[2] + '-' + m[3];
  m = s.match(/(?:^|[^\d])(0\d{1,2})[-.\s)]*(\d{3,4})[-.\s]*(\d{4})(?!\d)/);
  if (m) return m[1] + '-' + m[2] + '-' + m[3];
  return /\d{3}.*\d{4}/.test(s) ? s.trim() : ''; // 모양이 다르면(오타 등) 적힌 그대로
}

/* (예전) 캘린더에서 읽던 방식 — 지금은 쓰지 않음 */
function getCalendarPeopleFromCalendar_() {
  const cache = CacheService.getScriptCache();
  try { const hit = cache.get(CAL_CACHE_KEY); if (hit) return JSON.parse(hit); } catch (e) {}
  const now = Date.now();
  const from = new Date(now - CAL_DAYS_BACK * 864e5), to = new Date(now + CAL_DAYS_AHEAD * 864e5);
  let events = [];
  calendarsToRead_().forEach(cal => {
    try { events = events.concat(cal.getEvents(from, to)); } catch (e) { /* 읽을 수 없는 캘린더는 건너뜀 */ }
  });
  // 이름별로 일정 모으기 (최근 일정이 뒤로)
  const byName = {};
  events.forEach(ev => {
    const place = String(ev.getLocation() || '').trim();
    const title = ev.getTitle() || '';
    const titleInfo = calInfo_(title);
    // 제목에 생년월일이 있으면 ("한훈 생년월일 1940년 03월 12일") 장소가 없어도 어르신 일정으로 봄
    const name = calName_(title, !!place || !!titleInfo.birth);
    if (!name) return;
    const info = calInfo_(ev.getDescription() || '');
    ['birth', 'phone', 'ltcNo'].forEach(k => { if (!info[k] && titleInfo[k]) info[k] = titleInfo[k]; });
    info.addr = String(ev.getLocation() || '').trim() || info.addr || '';
    info.t = ev.getStartTime().getTime();
    (byName[name] = byName[name] || []).push(info);
  });
  const out = [];
  Object.keys(byName).forEach(name => {
    const list = byName[name].sort((a, b) => a.t - b.t);
    const births = list.map(x => x.birth).filter((b, i, a) => b && a.indexOf(b) === i);
    // 생년월일이 하나뿐(또는 없음)이면 한 분, 여러 개면 동명이인으로 나눔
    const groups = births.length <= 1 ? [list] : births.map(b => list.filter(x => x.birth === b));
    if (births.length > 1) {
      // 생년월일 없는 일정은 주소 앞부분이 같은 분에게 붙임
      list.filter(x => !x.birth && x.addr).forEach(x => {
        const g = groups.find(gr => gr.some(y => y.addr && y.addr.slice(0, 10) === x.addr.slice(0, 10)));
        if (g) g.push(x);
      });
    }
    groups.forEach(gr => {
      const p = { name: name, birth: '', addr: '', phone: '', ltcNo: '' };
      gr.sort((a, b) => a.t - b.t).forEach(x => { ['birth', 'addr', 'phone', 'ltcNo'].forEach(k => { if (x[k]) p[k] = x[k]; }); });
      out.push(p);
    });
  });
  const result = { people: out, at: new Date().toISOString() };
  try { cache.put(CAL_CACHE_KEY, JSON.stringify(result), CAL_CACHE_SECONDS); } catch (e) {}
  return result;
}

/** 일정 제목에서 어르신 이름
 *  1) 시간 바로 뒤의 이름: "독O코O접종완료(최,김) 10:50-11:25 이정자4️⃣(의사)…" → 이정자,
 *     "(노) 오전 9시 30분 이정자4️⃣(간호2)" → 이정자, "12:00~ 이정자", "11:00이정자(작업)"
 *  2) 없으면 "이름(" 꼴 중 일반 낱말이 아닌 것: "15시 30분 안정식(작업)" → 안정식
 *  3) 그래도 없으면 장소·생년월일이 있는 일정에서만 첫 이름 낱말: "한훈 첫방문" → 한훈 */
function calName_(title, hasPlace) {
  const ok = w => w && w.length >= 2 && w.length <= 4 && CAL_STOP.indexOf(w) < 0 && !/완료$|예정$|요청$/.test(w);
  const t0 = String(title || '')
    .replace(/[^가-힣A-Za-z0-9\s()\[\]~:,.\/\-]/g, ' ')   // 이모지·기호(4️⃣ ☆ ✪)
    .replace(/(19|20)\d{2}\s*[년.\-\/]\s*\d{1,2}\s*[월.\-\/]\s*\d{1,2}\s*일?/g, ' '); // 생년월일·날짜
  // 1) 시간(범위 포함) 바로 뒤
  const TM = '(?:오전|오후)?\\s*\\d{1,2}\\s*(?::\\s*\\d{2}|시(?:\\s*\\d{1,2}\\s*분)?)';
  const reTime = new RegExp(TM + '(?:\\s*[-~]\\s*(?:' + TM + ')?)?\\s*[-~]?\\s*([가-힣]{2,4})', 'g');
  let m;
  while ((m = reTime.exec(t0))) {
    const w = m[1].replace(/님$/, '');
    if (ok(w)) return w;
  }
  // 2) "이름(" 꼴
  const t = t0.replace(/([가-힣])\d+/g, '$1 ').replace(/\d{1,2}\s*[:시]\s*\d{0,2}\s*분?/g, ' ').replace(/오전|오후/g, ' ');
  const reParen = /([가-힣]{2,4})\s*(?:님)?\s*\(/g;
  while ((m = reParen.exec(t))) {
    const w = m[1].replace(/님$/, '');
    if (ok(w)) return w;
  }
  // 3) 장소·생년월일이 있는 일정의 첫 이름 낱말
  if (!hasPlace) return '';
  const words = t.replace(/\([^)]*\)/g, ' ').replace(/[^가-힣\s]/g, ' ').split(/\s+/).map(x => x.replace(/님$/, ''));
  return words.find(ok) || '';
}

/** 일정 설명에서 연락처·생년월일·인정번호 */
function calInfo_(desc) {
  const out = {};
  const d = String(desc).replace(/<[^>]+>/g, '\n'); // 설명이 HTML로 저장된 경우
  const phone = d.match(/01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}/);
  if (phone) out.phone = phone[0].replace(/[.\s]/g, '-');
  const rrn = d.match(/(?:^|[^\d])(\d{2})(\d{2})(\d{2})\s*-\s*([1-8])\d{0,6}/);
  if (rrn) {
    const century = '34'.indexOf(rrn[4]) >= 0 || '78'.indexOf(rrn[4]) >= 0 ? '20' : '19';
    out.birth = century + rrn[1] + '-' + rrn[2] + '-' + rrn[3];
  } else {
    // "생년월일 1940년 03월 12일", "1940.3.12", "1940-03-12" (방문 날짜와 헷갈리지 않게 20년 이상 전의 해만)
    const maxYear = new Date().getFullYear() - 20;
    const re = /(19\d{2}|20\d{2})\s*[년.\-\/]\s*(\d{1,2})\s*[월.\-\/]\s*(\d{1,2})/g;
    let b;
    while ((b = re.exec(d))) {
      const y = +b[1], mo = +b[2], da = +b[3];
      if (y <= maxYear && mo >= 1 && mo <= 12 && da >= 1 && da <= 31) {
        out.birth = b[1] + '-' + ('0' + mo).slice(-2) + '-' + ('0' + da).slice(-2);
        break;
      }
    }
  }
  const ltc = d.match(/L\s*-?\s*(\d{10})(?!\d)/);
  if (ltc) out.ltcNo = 'L' + ltc[1];
  const addr = d.match(/주소\s*[:：]\s*([^\n]+)/);
  if (addr) out.addr = addr[1].trim();
  return out;
}

/** 화면을 열 때 환자 목록(지난 기록 포함)과 저장 위치를 돌려줌 */
function getInitData_() {
  const { folder, ss } = ensureStorage_();
  const sh = getSheet_(ss);
  const patients = {};
  const lastRow = sh.getLastRow();
  if (lastRow > 1) {
    const values = sh.getRange(1, 1, lastRow, sh.getLastColumn()).getDisplayValues();
    const header = values[0];
    const nameCol = header.indexOf('환자명');
    const birthCol = header.indexOf('생년월일');
    for (let r = 1; r < values.length; r++) {
      const name = nameCol >= 0 ? values[r][nameCol] : '';
      if (!name) continue;
      const birth = birthCol >= 0 ? values[r][birthCol] : '';
      const last = {};
      header.forEach((h, i) => { if (h && values[r][i] !== '') last[h] = values[r][i]; });
      patients[name + '|' + birth] = { name: name, birth: birth, last: last }; // 아래 행일수록 최신
    }
  }
  return {
    patients: Object.keys(patients).map(k => patients[k]),
    sheetUrl: ss.getUrl(),
    folderUrl: folder.getUrl(),
    user: Session.getActiveUser().getEmail() || '',
    version: APP_VERSION
  };
}

/**
 * [저장] 버튼: 시트에 '임시저장' 상태로 기록 (같은 기록은 같은 줄을 덮어씀, 문서는 만들지 않음)
 * record = { id, author, meta:{patient,birth,date,visitType}, crisis:[...],
 *            sections:[{title, items:[{label, value}]}] }
 */
function saveDraft_(record) {
  return upsertVisit_(record, false);
}

/** [전송] 버튼: 방문기록지 문서를 만들고 같은 줄을 '전송완료'로 바꿈 */
function saveVisit_(record) {
  return upsertVisit_(record, true);
}

function upsertVisit_(record, final) {
  if (!record || !record.id || !record.meta || !record.meta.patient || !record.meta.date) {
    throw new Error('환자명과 방문일은 꼭 입력해야 합니다.');
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const { folder, ss } = ensureStorage_();
    const sh = getSheet_(ss);

    // 이미 있는 기록(저장했던 기록, 또는 네트워크 재시도)은 같은 줄을 찾아 갱신
    let rowNo = 0;
    if (sh.getLastRow() > 1) {
      const found = sh.getRange(2, 1, sh.getLastRow() - 1, 1)
        .createTextFinder(record.id).matchEntireCell(true).findNext();
      if (found) rowNo = found.getRow();
    }
    if (rowNo) {
      const header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
      const cell = name => header.indexOf(name) >= 0 ? sh.getRange(rowNo, header.indexOf(name) + 1).getDisplayValue() : '';
      if (cell(STATUS_HEADER) === STATUS_SENT) {
        // 이미 전송 완료된 기록: 중복 문서를 만들지 않음
        return { ok: true, duplicate: true, docUrl: cell(LINK_HEADER), sheetUrl: ss.getUrl() };
      }
    }

    const docUrl = final && CREATE_DOC ? createDoc_(folder, record) : '';
    const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');

    const data = {};
    data['기록ID'] = record.id;
    data['전송시각'] = now;
    data['작성자'] = record.author || '';
    data['구글계정'] = Session.getActiveUser().getEmail() || '';
    data[STATUS_HEADER] = final ? STATUS_SENT : STATUS_DRAFT;
    (record.sections || []).forEach(sec => {
      (sec.items || []).forEach(it => { data[it.label] = it.value || ''; });
    });
    data[LINK_HEADER] = docUrl;

    const header = ensureHeaders_(sh, Object.keys(data));
    const row = header.map(h => safeCell_(data[h]));
    const target = sh.getRange(rowNo || sh.getLastRow() + 1, 1, 1, row.length);
    target.setNumberFormat('@').setValues([row]);
    return { ok: true, docUrl: docUrl, sheetUrl: ss.getUrl(), status: data[STATUS_HEADER] };
  } finally {
    lock.releaseLock();
  }
}

/* =====================================================================
 *  환자카드 — 방문기록 시트를 환자(이름+생년월일)별로 묶어 날짜순으로 보여 줌
 *  방문예정 — 방문해야 할 분 목록. 같은 기록부의 '방문예정' 탭에 한 줄씩
 * ===================================================================== */
const CARD_INFO = ['장기요양등급', '장기요양기관명', '장애정도', '장애유형', '동거형태', '주돌봄자', '소득구분'];
const TODO_SHEET = '방문예정';
const TODO_HEADERS = ['기록ID', '등록시각', '작성자', '이름', '생년월일', '예정일', '내용', '상태', '완료시각', '구글계정'];
const TODO_OPEN = '예정';
const TODO_DONE = '완료';

/** [환자카드] 탭: 환자별 방문 기록 (최근 방문이 위) */
function getPatientCards_() {
  const { ss } = ensureStorage_();
  const sh = getSheet_(ss);
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return { cards: [] };
  const values = sh.getRange(1, 1, lastRow, sh.getLastColumn()).getDisplayValues();
  const header = values[0];
  const at = (row, name) => header.indexOf(name) >= 0 ? String(row[header.indexOf(name)] || '').trim() : '';

  // 생년월일이 빠진 줄은, 같은 이름의 생년월일이 하나뿐이면 그 분으로 묶음
  const births = {};
  for (let r = 1; r < values.length; r++) {
    const name = at(values[r], '환자명'), birth = at(values[r], '생년월일');
    if (!name) continue;
    births[name] = births[name] || [];
    if (birth && births[name].indexOf(birth) < 0) births[name].push(birth);
  }

  const cards = {};
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    const name = at(row, '환자명');
    if (!name) continue;
    let birth = at(row, '생년월일');
    if (!birth && births[name].length === 1) birth = births[name][0];
    const key = name + '|' + birth;
    const card = cards[key] || (cards[key] = { key: key, name: name, birth: birth, info: {}, visits: [] });
    CARD_INFO.forEach(h => { const v = at(row, h); if (v) card.info[h] = v; }); // 아래 줄일수록 최신
    card.visits.push({
      row: r, date: at(row, '방문일'), type: at(row, '방문유형'), author: at(row, '작성자'),
      status: at(row, STATUS_HEADER), crisis: at(row, '위기신호'), needs: at(row, '확인된 욕구'),
      memo: at(row, '상담내용'), plan: at(row, '향후 계획'), doc: at(row, LINK_HEADER)
    });
  }
  const list = Object.keys(cards).map(k => cards[k]);
  list.forEach(c => c.visits.sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.row - a.row));
  list.sort((a, b) => ((b.visits[0] || {}).date || '').localeCompare((a.visits[0] || {}).date || ''));
  return { cards: list };
}

/** [방문예정] 탭: 전체 목록 */
function getTodos_() {
  const { ss } = ensureStorage_();
  const sh = getTodoSheet_(ss);
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return { todos: [] };
  const values = sh.getRange(1, 1, lastRow, sh.getLastColumn()).getDisplayValues();
  const header = values[0];
  const todos = values.slice(1).filter(row => row[0]).map(row => {
    const at = name => header.indexOf(name) >= 0 ? String(row[header.indexOf(name)] || '') : '';
    return {
      id: at('기록ID'), created: at('등록시각'), author: at('작성자'), name: at('이름'), birth: at('생년월일'),
      due: at('예정일'), note: at('내용'), done: at('상태') === TODO_DONE, doneAt: at('완료시각')
    };
  });
  return { todos: todos };
}

/** 방문예정 추가·수정·완료 (같은 기록ID는 같은 줄을 덮어씀) */
function saveTodo_(t) {
  if (!t || !t.id || !String(t.name || '').trim()) throw new Error('방문할 분 이름을 입력해 주세요.');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const { ss } = ensureStorage_();
    const sh = getTodoSheet_(ss);
    const header = ensureHeaders_(sh, TODO_HEADERS);
    const rowNo = findRowById_(sh, t.id);
    const prev = rowNo ? sh.getRange(rowNo, 1, 1, header.length).getDisplayValues()[0] : [];
    const old = name => header.indexOf(name) >= 0 ? (prev[header.indexOf(name)] || '') : '';
    const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
    const data = {
      '기록ID': t.id,
      '등록시각': old('등록시각') || now,
      '작성자': t.author || '',
      '이름': String(t.name).trim(),
      '생년월일': t.birth || '',
      '예정일': t.due || '',
      '내용': t.note || '',
      '상태': t.done ? TODO_DONE : TODO_OPEN,
      '완료시각': t.done ? (old('완료시각') || now) : '',
      '구글계정': Session.getActiveUser().getEmail() || old('구글계정')
    };
    const row = header.map(h => safeCell_(data[h]));
    sh.getRange(rowNo || sh.getLastRow() + 1, 1, 1, row.length).setNumberFormat('@').setValues([row]);
    return { ok: true, todo: { id: t.id, created: data['등록시각'], author: data['작성자'], name: data['이름'], birth: data['생년월일'],
      due: data['예정일'], note: data['내용'], done: !!t.done, doneAt: data['완료시각'] } };
  } finally {
    lock.releaseLock();
  }
}

/** 방문예정 삭제 */
function deleteTodo_(id) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const { ss } = ensureStorage_();
    const sh = getTodoSheet_(ss);
    const rowNo = findRowById_(sh, id);
    if (rowNo) sh.deleteRow(rowNo);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function getTodoSheet_(ss) {
  let sh = ss.getSheetByName(TODO_SHEET);
  if (!sh) sh = ss.insertSheet(TODO_SHEET);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, TODO_HEADERS.length).setValues([TODO_HEADERS]);
    sh.setFrozenRows(1);
    sh.getRange('1:1').setFontWeight('bold').setBackground('#e8f0fe');
  }
  return sh;
}

/** 첫 열(기록ID)에서 같은 ID의 줄 번호 (없으면 0) */
function findRowById_(sh, id) {
  if (!id || sh.getLastRow() < 2) return 0;
  const found = sh.getRange(2, 1, sh.getLastRow() - 1, 1)
    .createTextFinder(String(id)).matchEntireCell(true).findNext();
  return found ? found.getRow() : 0;
}

/* ---------------- 내부 함수 ---------------- */

function ensureStorage_() {
  const props = PropertiesService.getScriptProperties();
  const folderId = TARGET_FOLDER_ID || props.getProperty('FOLDER_ID');
  const sheetId = props.getProperty('SHEET_ID');
  let folder, ss;

  if (folderId) {
    try { folder = DriveApp.getFolderById(folderId); }
    catch (e) { throw new Error('방문기록지 폴더에 접근할 수 없습니다. 폴더 주인에게 편집자 공유를 요청하세요.'); }
  } else {
    folder = DriveApp.createFolder(FOLDER_NAME);
    props.setProperty('FOLDER_ID', folder.getId());
  }

  if (sheetId) {
    try { ss = SpreadsheetApp.openById(sheetId); }
    catch (e) { throw new Error('기록 시트에 접근할 수 없습니다. 관리자에게 공유를 요청하세요.'); }
  } else {
    ss = SpreadsheetApp.create(SHEET_FILE_NAME);
    DriveApp.getFileById(ss.getId()).moveTo(folder);
    ss.getSheets()[0].setName(SHEET_NAME);
    props.setProperty('SHEET_ID', ss.getId());
  }
  return { folder: folder, ss: ss };
}

function getSheet_(ss) {
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) sh = ss.insertSheet(SHEET_NAME);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, BASE_HEADERS.length).setValues([BASE_HEADERS]);
    sh.setFrozenRows(1);
    sh.getRange('1:1').setFontWeight('bold').setBackground('#e8f0fe');
  }
  return sh;
}

/** 체크리스트 항목이 바뀌어도 새 열을 자동으로 추가 (상담기록지 링크는 항상 맨 끝 쪽) */
function ensureHeaders_(sh, keys) {
  const lastCol = sh.getLastColumn();
  const header = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  const missing = keys.filter(k => header.indexOf(k) < 0);
  if (missing.length) {
    sh.getRange(1, lastCol + 1, 1, missing.length).setValues([missing])
      .setFontWeight('bold').setBackground('#e8f0fe');
    return header.concat(missing);
  }
  return header;
}

/** 시트 수식 주입 방지 */
function safeCell_(v) {
  if (v === undefined || v === null) return '';
  const s = String(v);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

/** 하위 폴더를 이름으로 찾고, 없으면 만듦 */
/* =====================================================================
 *  문자서명 — 별도 「문자서명」 앱이 받은 서명(링크번호.png)을 찾아 돌려줌
 *  (그 앱은 서명 그림만 저장하고 개인정보는 다루지 않음)
 * ===================================================================== */
const SMS_SIGN_FOLDER = '문자서명';
function getSmsSignature_(token) {
  if (!/^[a-f0-9]{24}-[a-z0-9]{6,12}$/.test(String(token || ''))) throw new Error('서명 링크 번호가 올바르지 않습니다.');
  const { folder } = ensureStorage_();
  const box = getSubFolder_(folder, SMS_SIGN_FOLDER);
  const it = box.getFilesByName(token + '.png');
  if (!it.hasNext()) return { status: 'wait' };
  const file = it.next();
  const sig = 'data:image/png;base64,' + Utilities.base64Encode(file.getBlob().getBytes());
  // 14일 지난 서명 그림은 정리 (동의서 PDF 안에는 남아 있음)
  const old = Date.now() - 14 * 864e5, all = box.getFiles();
  while (all.hasNext()) { const f = all.next(); if (f.getDateCreated().getTime() < old) f.setTrashed(true); }
  return { status: 'done', sig: sig };
}

function getSubFolder_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

/**
 * 방문기록지(구글 문서)를 작성자별·월별 폴더에 만듦
 *   지정 폴더 / 김민정 / 2026-10 / 방문기록지_환자명_작성자_날짜
 */
function createDoc_(folder, record) {
  const m = record.meta;
  const v = {};
  (record.sections || []).forEach(sec => (sec.items || []).forEach(it => { v[it.label] = it.value || ''; }));
  const birth = m.birth || v['생년월일'] || '';
  const clean = t => String(t || '').replace(/[\\/:*?"<>|_]/g, ' ').trim();
  const name = ['방문기록지', clean(m.patient), clean(record.author) || '작성자미상', m.date].join('_');

  const doc = DocumentApp.create(name);
  try {
    const body = doc.getBody();
    body.setMarginTop(36);
    body.setMarginBottom(36);
    body.setMarginLeft(44);
    body.setMarginRight(44);

    // 주의: Paragraph.setText()는 아무것도 돌려주지 않으므로 이어 쓰지(체이닝) 않음
    const title = body.getParagraphs()[0];
    title.setText(DOC_TITLE);
    title.setHeading(DocumentApp.ParagraphHeading.TITLE);
    title.setAlignment(DocumentApp.HorizontalAlignment.CENTER);

    // 머리 표: 인적사항
    const head = body.appendTable([
      ['환자명', m.patient, '생년월일', birth],
      ['방문일', m.date, '방문유형', m.visitType || ''],
      ['장기요양등급', v['장기요양등급'] || '', '장기요양기관', v['장기요양기관명'] || ''],
      ['장애정도', v['장애정도'] || '', '장애유형', v['장애유형'] || '']
    ]);
    head.setBorderColor('#9aa0a6');
    for (let r = 0; r < head.getNumRows(); r++) {
      [0, 2].forEach(c => styleLabelCell_(head.getRow(r).getCell(c)));
    }

    if (record.crisis && record.crisis.length) {
      const warn = body.appendParagraph('⚠ 위기신호: ' + record.crisis.join(', '));
      warn.editAsText().setBold(true);
      warn.editAsText().setForegroundColor('#c5221f');
    }

    const inHead = ['환자명', '생년월일', '방문일', '방문유형', '장기요양등급', '장기요양기관명', '장애정도', '장애유형', '작성자'];
    (record.sections || []).forEach(sec => {
      const rows = (sec.items || []).filter(it => it.value && inHead.indexOf(it.label) < 0)
        .map(it => [it.label, String(it.value)]);
      if (!rows.length) return;
      const h = body.appendParagraph('■ ' + sec.title);
      h.setHeading(DocumentApp.ParagraphHeading.HEADING3);
      const table = body.appendTable(rows);
      table.setBorderColor('#9aa0a6');
      for (let i = 0; i < table.getNumRows(); i++) {
        const cell = table.getRow(i).getCell(0);
        cell.setWidth(110);
        styleLabelCell_(cell);
      }
    });

    const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
    body.appendParagraph('');
    const sign = body.appendParagraph('작성일시: ' + now + '        작성자: ' + (record.author || '') + '  (서명)');
    sign.setAlignment(DocumentApp.HorizontalAlignment.RIGHT);
    doc.saveAndClose();

    const authorFolder = getSubFolder_(folder, clean(record.author) || '작성자미상');
    const monthFolder = getSubFolder_(authorFolder, String(m.date).slice(0, 7));
    DriveApp.getFileById(doc.getId()).moveTo(monthFolder);
  } catch (e) {
    // 실패하면 빈 문서가 내 드라이브에 남지 않도록 휴지통으로
    try { DriveApp.getFileById(doc.getId()).setTrashed(true); } catch (e2) {}
    throw e;
  }
  return doc.getUrl();
}

function styleLabelCell_(cell) {
  cell.setBackgroundColor('#f1f3f4');
  cell.editAsText().setBold(true);
}

/* =====================================================================
 *  동의서 — 「장기요양 재택의료센터 시범사업」 신청서 및 개인정보 수집·이용 및 제공 동의서(공단용)
 *  저장 위치: 「업무기록지」 / 환자별 서류 / 성명_생년월일 / 동의서(서식)_성명_YYYY-MM-DD.pdf
 *  시트: 같은 기록부의 '동의서' 탭에 한 줄씩
 * ===================================================================== */
const CONSENT_SHEET = '동의서';
const CONSENT_FOLDER = '동의서';
const CONSENT_TITLE = '「장기요양 재택의료센터 시범사업」 참여를 위한\n신청서 및 개인정보 수집·이용 및 제공 동의서 (공단용)';

function saveConsent_(c) {
  if (!c || !c.id || !c.person || !c.person.name) throw new Error('성명을 입력해 주세요.');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const { folder, ss } = ensureStorage_();
    let sh = ss.getSheetByName(CONSENT_SHEET);
    if (!sh) {
      sh = ss.insertSheet(CONSENT_SHEET);
      sh.getRange(1, 1, 1, 4).setValues([['기록ID', '전송시각', '담당자', '구글계정']]);
      sh.setFrozenRows(1);
      sh.getRange('1:1').setFontWeight('bold').setBackground('#e8f0fe');
    }
    // 같은 동의서를 다시 보낸 경우 중복 저장하지 않음
    if (sh.getLastRow() > 1) {
      const found = sh.getRange(2, 1, sh.getLastRow() - 1, 1).createTextFinder(c.id).matchEntireCell(true).findNext();
      if (found) {
        const header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
        const col = header.indexOf('동의서PDF');
        return { ok: true, duplicate: true, pdfUrl: col >= 0 ? sh.getRange(found.getRow(), col + 1).getDisplayValue() : '' };
      }
    }

    const pdfUrl = createConsentPdf_(folder, c);
    const p = c.person, px = c.proxy;
    const data = {
      '기록ID': c.id,
      '전송시각': Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss'),
      '담당자': c.staff || '',
      '구글계정': Session.getActiveUser().getEmail() || '',
      '서식': (c.form && c.form.label) || '공단용',
      '동의일': c.date, '성명': p.name, '생년월일': p.birth, '장기요양인정번호': p.ltcNo,
      '연락처': p.phone, '주소(주민등록지)': p.addr, '실제 거주지': p.addr2
    };
    (c.self || []).forEach(it => { data['본인 ' + it.title.replace(/^\d+\.\s*/, '').replace(/\s*내역$/, '')] = it.answer || ''; });
    data['대리인 작성'] = px ? '예' : '아니오';
    data['대리인 성명'] = px ? px.name : '';
    data['대리인 연락처'] = px ? px.phone : '';
    data['신청인과의 관계'] = px ? px.relation : '';
    ((px && px.items) || []).forEach(it => { data['대리인 ' + it.title.replace(/^\d+\.\s*/, '').replace(/\s*내역$/, '')] = it.answer || ''; });
    data['행정정보 공동이용'] = px ? (px.admin || '') : '';
    data['동의서PDF'] = pdfUrl;

    const header = ensureHeaders_(sh, Object.keys(data));
    const row = header.map(h => safeCell_(data[h]));
    sh.getRange(sh.getLastRow() + 1, 1, 1, row.length).setNumberFormat('@').setValues([row]);
    // 환자서류현황 O/X 갱신 (실패해도 동의서 저장은 성공. 다음에 그 환자를 열 때 다시 맞춰짐)
    try { syncDocRow_(ss, { name: p.name, birth: p.birth, ltcNo: p.ltcNo }); } catch (e) { console.error(e); }
    return { ok: true, pdfUrl: pdfUrl };
  } finally {
    lock.releaseLock();
  }
}

function sigBlob_(dataUrl, name) {
  const m = String(dataUrl || '').match(/^data:image\/png;base64,(.+)$/);
  return m ? Utilities.newBlob(Utilities.base64Decode(m[1]), 'image/png', name) : null;
}

function para_(body, text, opt) {
  opt = opt || {};
  const p = body.appendParagraph(text);
  if (opt.heading) p.setHeading(opt.heading);
  if (opt.align) p.setAlignment(opt.align);
  const t = p.editAsText();
  if (opt.bold) t.setBold(true);
  if (opt.size) t.setFontSize(opt.size);
  if (opt.color) t.setForegroundColor(opt.color);
  return p;
}

/** 서명 줄: "본인 성명  홍길동  [서명 이미지]  (서명 또는 인)" */
function signLine_(body, label, name, dataUrl) {
  const p = body.appendParagraph(label + '   ' + name + '   ');
  p.setAlignment(DocumentApp.HorizontalAlignment.RIGHT);
  p.editAsText().setBold(true);
  const blob = sigBlob_(dataUrl, 'sign.png');
  if (blob) {
    const img = p.appendInlineImage(blob);
    const w = 150;
    img.setWidth(w);
    img.setHeight(Math.round(w * img.getHeight() / img.getWidth()));
  }
  p.appendText('  (서명 또는 인)');
}

function consentItems_(body, items) {
  // 서식처럼 [내 역 | 확인(√ 체크)] 표
  const rows = [['내                    역', '확 인\n(√ 체크)']];
  items.forEach(it => {
    const yes = it.answer === '동의함';
    rows.push([it.title + '\n' + it.lines.join('\n'), (yes ? '☑' : '☐') + '\n동의함\n\n' + (yes ? '☐' : '☑') + '\n동의안함']);
  });
  const t = body.appendTable(rows);
  t.setBorderColor('#5f6368');
  const head = t.getRow(0);
  [0, 1].forEach(k => {
    const cell = head.getCell(k);
    cell.setBackgroundColor('#dfe9f7');
    cell.editAsText().setBold(true).setFontSize(10);
    cell.getChild(0).asParagraph().setAlignment(DocumentApp.HorizontalAlignment.CENTER);
  });
  for (let r = 1; r < t.getNumRows(); r++) {
    const left = t.getRow(r).getCell(0), right = t.getRow(r).getCell(1);
    left.editAsText().setFontSize(9);
    left.getChild(0).asParagraph().editAsText().setBold(true);
    right.setWidth(70);
    right.editAsText().setFontSize(10).setBold(true);
    right.getChild(0).asParagraph().setAlignment(DocumentApp.HorizontalAlignment.CENTER);
    const yes = items[r - 1].answer === '동의함';
    right.editAsText().setForegroundColor(yes ? '#188038' : '#c5221f');
  }
  head.getCell(1).setWidth(70);
}

function labelTable_(body, rows, labelCols) {
  const t = body.appendTable(rows);
  t.setBorderColor('#5f6368');
  for (let r = 0; r < t.getNumRows(); r++) {
    labelCols.forEach(k => { if (k < t.getRow(r).getNumCells()) styleLabelCell_(t.getRow(r).getCell(k)); });
  }
  return t;
}

/** 동의서 PDF를 넣을 곳: 환자 폴더 (생년월일이 온전하지 않으면 예전처럼 동의서/월 폴더) */
function consentBox_(folder, c) {
  let p;
  try { p = docPerson_(c.person); }
  catch (e) { return getSubFolder_(getSubFolder_(folder, CONSENT_FOLDER), String(c.date).slice(0, 7)); }
  return patientFolder_(p, true);
}

/** 휴대폰에서 원본 서식 위에 찍어 보낸 페이지 이미지들로 PDF를 만듦 */
function createImagePdf_(folder, c, name) {
  const doc = DocumentApp.create(name);
  try {
    const body = doc.getBody();
    body.setPageWidth(595.3);
    body.setPageHeight(841.9);
    body.setMarginTop(0);
    body.setMarginBottom(0);
    body.setMarginLeft(0);
    body.setMarginRight(0);
    c.pages.forEach((url, i) => {
      const m = String(url).match(/^data:image\/(jpeg|png);base64,(.+)$/);
      if (!m) throw new Error('서식 이미지가 올바르지 않습니다.');
      const blob = Utilities.newBlob(Utilities.base64Decode(m[2]), 'image/' + m[1], 'page' + (i + 1) + '.' + (m[1] === 'png' ? 'png' : 'jpg'));
      const para = i === 0 ? body.getParagraphs()[0] : body.appendParagraph('');
      para.setSpacingBefore(0);
      para.setSpacingAfter(0);
      para.setLineSpacing(1);
      const img = para.appendInlineImage(blob);
      img.setWidth(594);
      img.setHeight(840);
    });
    doc.saveAndClose();
    const box = consentBox_(folder, c);
    const pdf = box.createFile(DriveApp.getFileById(doc.getId()).getAs('application/pdf'));
    pdf.setName(name + '.pdf');
    DriveApp.getFileById(doc.getId()).setTrashed(true);
    return pdf.getUrl();
  } catch (e) {
    try { DriveApp.getFileById(doc.getId()).setTrashed(true); } catch (e2) {}
    throw e;
  }
}

function createConsentPdf_(folder, c) {
  const p = c.person, px = c.proxy, f = c.form || {};
  if (c.pages && c.pages.length) {
    const cl = t => String(t || '').replace(/[\\/:*?"<>|_]/g, ' ').trim();
    return createImagePdf_(folder, c, ['동의서(' + (f.label || '공단용') + ')', cl(p.name), c.date].join('_'));
  }
  const clean = t => String(t || '').replace(/[\\/:*?"<>|_]/g, ' ').trim();
  const name = ['동의서(' + (f.label || '공단용') + ')', clean(p.name), c.date].join('_');
  const doc = DocumentApp.create(name);
  try {
    const body = doc.getBody();
    body.setMarginTop(32);
    body.setMarginBottom(32);
    body.setMarginLeft(40);
    body.setMarginRight(40);
    const H = DocumentApp.ParagraphHeading, A = DocumentApp.HorizontalAlignment;
    const ymd = String(c.date).split('-');
    const dateText = ymd[0] + ' 년  ' + ymd[1] + ' 월  ' + ymd[2] + ' 일';

    const first = body.getParagraphs()[0];
    first.setText(f.no || '[별지 제1호 서식]');
    first.editAsText().setFontSize(8);
    const titleTable = body.appendTable([[f.title || CONSENT_TITLE]]);
    titleTable.setBorderColor('#000000');
    const tc = titleTable.getRow(0).getCell(0);
    tc.editAsText().setBold(true).setFontSize(15);
    tc.getChild(0).asParagraph().setAlignment(A.CENTER);

    para_(body, '[ 신청서 ]', { heading: H.HEADING2 });
    labelTable_(body, [
      ['성명', p.name, '장기요양인정번호', p.ltcNo || 'L'],
      ['생년월일', p.birth, '연락처', p.phone || ''],
      ['주소 (주민등록지)', p.addr || '', '실제 거주지', p.addr2 || '']
    ], [0, 2]);
    para_(body, '※ 실제 거주지는 주민등록지와 동일한 경우에는 적지 않습니다.', { size: 8 });
    para_(body, '※ 본 사업은 거동이 불편하여 병원 등 의료서비스 이용이 어려운 분에게 월 1회 방문진료, 월 2회 방문간호를 기본 제공하고 지역 내 복지 서비스를 연계해주는 사업으로 본인부담금이 일부 발생합니다.', { size: 9 });

    para_(body, '□ 시범사업 서비스 제공 사항', { bold: true });
    labelTable_(body, [
      ['포괄평가', '질병 등 건강문제와 사회·환경적 문제 등 포괄적으로 평가'],
      ['케어플랜', '포괄평가 후 효율적인 질환 관리 및 돌봄 가능하도록 계획 수립'],
      ['직종별 서비스', '방문진료: 의사가 방문하여 진찰, 처방, 검사, 상담 등을 제공\n방문간호: 간호사가 방문하여 진료보조, 교육·상담, 투약지도 등을 제공\n정기상담: 사회복지사가 방문 또는 유선으로 상담 및 욕구 파악'],
      ['지역사회 자원연계', '지역 내 장기요양기관, 지자체, 복지관 등의 요양·돌봄 서비스 연계']
    ], [0]).editAsText().setFontSize(9);

    para_(body, f.section || '[ 개인정보 수집·이용 및 제공 동의서 ]', { heading: H.HEADING2 });
    if (f.intro) para_(body, f.intro, { size: 9 });
    consentItems_(body, c.self || []);
    para_(body, dateText, { align: A.RIGHT, bold: true });
    signLine_(body, '본인 성명', p.name, c.selfSig);
    para_(body, f.addressee || '국민건강보험공단 귀중', { bold: true, size: 13 });

    if (px) {
      body.appendPageBreak();
      para_(body, f.proxySection || '[ 대리인의 개인정보 수집·이용 및 제공 동의서 ]', { heading: H.HEADING2 });
      para_(body, f.proxyNote || '', { size: 9, bold: true });
      labelTable_(body, [['대리인(가족) 성명', px.name, '연락처', px.phone || ''], ['신청인과의 관계', px.relation || '', '', '']], [0, 2]);
      consentItems_(body, px.items || []);
      para_(body, dateText, { align: A.RIGHT, bold: true });
      signLine_(body, '대리인 성명', px.name, px.sig);
      para_(body, '- 주민등록번호, 외국인등록번호는 국민건강보험법 시행령 제81조(민감정보 및 고유식별 정보의 처리), 노인장기요양법 시행령 제28조의3(민감정보 및 고유식별정보의 처리)등에 따라 처리합니다.', { size: 8 });
      para_(body, '- 대리인의 범위는 노인장기요양보험법 제22조(장기요양인정 신청 등에 대한 대리) 및 민법 제779조(가족의 범위)에 따른 가족으로서 배우자, 직계혈족 및 형제자매, 생계를 같이하는 직계혈족의 배우자, 생계를 같이하는 배우자의 직계혈족 및 배우자의 형제자매를 뜻하며 신청 시 대리인 신분증 확인 및 위임장 제출이 필요합니다.', { size: 8 });
      if (f.methodTable) {
        const mt = body.appendTable([
          ['신청방법', '신청자', '증빙서류 확인방법'],
          ['지사방문(내방)', '신청인(본인)', '- 신청인의 신분증 제시'],
          ['지사방문(내방)', '대리인(가족)', '- 신청인 및 대리인(가족)의 신분증 제시\n- 신청인(본인)의 개인정보 수집·이용·제3자 제공 동의에 대한 위임장'],
          ['우편접수', '신청인(본인)', '- 신청인의 신분증 사본 제출'],
          ['우편접수', '대리인(가족)', '- 신청인 및 대리인(가족)의 신분증 사본 제출\n- 신청인(본인)의 개인정보 수집·이용·제3자 제공 동의에 대한 위임장']
        ]);
        mt.setBorderColor('#5f6368');
        mt.editAsText().setFontSize(8);
        [0, 1, 2].forEach(k => styleLabelCell_(mt.getRow(0).getCell(k)));
        para_(body, '- 대리인(가족)이 신청서 및 개인정보 수집·이용·제3자 제공 동의서를 작성할 경우에만 대리인의 정보를 수집·이용·제3자 제공합니다.', { size: 8 });
      }

      if (px.adminText) {
        para_(body, '행정정보 공동이용 동의서', { heading: H.HEADING2, align: A.CENTER });
        para_(body, px.adminText);
        const ok = px.admin === '동의함';
        para_(body, (ok ? '☑' : '☐') + ' 동의함     ' + (ok ? '☐' : '☑') + ' 동의안함', { bold: true, color: ok ? '#188038' : '#c5221f' });
        para_(body, px.adminNote || '', { size: 9 });
        signLine_(body, '대리인 성명', px.name, px.adminSig);
      }
      para_(body, f.addressee || '국민건강보험공단 귀중', { bold: true, size: 13 });
    }

    const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
    para_(body, '전자 서명 접수: ' + now + ' · 담당자 ' + (c.staff || ''), { size: 8, color: '#5f6368' });
    doc.saveAndClose();

    const box = consentBox_(folder, c);
    const pdf = box.createFile(DriveApp.getFileById(doc.getId()).getAs('application/pdf'));
    pdf.setName(name + '.pdf');
    DriveApp.getFileById(doc.getId()).setTrashed(true); // PDF만 남김
    return pdf.getUrl();
  } catch (e) {
    try { DriveApp.getFileById(doc.getId()).setTrashed(true); } catch (e2) {}
    throw e;
  }
}


/* =====================================================================
 *  환자서류 — 얼굴사진·신분증·장기요양인정서·타병원처방전·욕창사진
 *  저장 위치: 「업무기록지」 폴더 / 환자별 서류 / 홍길동_1945-03-12 / 얼굴사진_홍길동_2026-12-25_143022.jpg
 *             (이름이 같은 분이 섞이지 않도록 폴더 이름에 생년월일을 붙임)
 *             동의서 PDF도 같은 환자 폴더에 저장
 *  시트: 「업무기록지」 폴더의 '환자서류현황' 시트에 환자 1명 = 1줄, 동의서·사진 등록 여부를 O/X로 표시
 *   - 사진 칸: 환자 폴더에 실제로 파일이 있으면 O (드라이브에서 지우면 다음에 그 환자를 열 때 X)
 *   - 동의서 칸: '동의서' 탭에 기록이 있으면 O. 종이 동의서를 받아 시트에 직접 O로 적은 것도 그대로 둠
 * ===================================================================== */
const HUB_FOLDER_ID = '1reBHfwET1DKBuD14xxgJeuQ2o5nvAv3G'; // 「업무기록지」 폴더: 환자별 서류와 현황 시트가 모이는 곳
const DOCS_FOLDER = '환자별 서류';
const DOCS_SHEET = '환자서류현황';
const DOC_PHOTOS = ['얼굴사진', '신분증', '장기요양인정서', '타병원처방전', '욕창사진'];
const DOC_CONSENTS = ['공단용', '재택의료센터용', '일차의료', '장애인주치의']; // 화면의 동의서 종류 이름과 같아야 함
const consentCol_ = label => '동의서(' + label + ')';
const DOC_HEADERS = ['이름', '생년월일', '장기요양번호'].concat(DOC_CONSENTS.map(consentCol_), DOC_PHOTOS, ['환자폴더', '최근수정']);

function docPerson_(p) {
  const name = String((p && p.name) || '').replace(/[\\/:*?"<>|_]/g, ' ').trim();
  const birth = String((p && p.birth) || '').trim();
  if (!name) throw new Error('환자 이름을 입력해 주세요.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birth)) throw new Error('생년월일을 8자리로 입력해 주세요. (예: 19450312)');
  return { name: name, birth: birth, ltcNo: ltcText_(p.ltcNo) };
}
function ltcText_(v) { const s = String(v || '').trim(); return /^L?$/i.test(s) ? '' : s; }

function hubFolder_() {
  try { return DriveApp.getFolderById(HUB_FOLDER_ID); }
  catch (e) { throw new Error('「업무기록지」 폴더에 접근할 수 없습니다. 폴더 주인에게 편집자 공유를 요청하세요.'); }
}

/** 환자 폴더 (create가 아니면 없을 때 null) */
function patientFolder_(p, create) {
  const folder = hubFolder_();
  const name = p.name + '_' + p.birth;
  if (create) return getSubFolder_(getSubFolder_(folder, DOCS_FOLDER), name);
  const top = folder.getFoldersByName(DOCS_FOLDER);
  if (!top.hasNext()) return null;
  const it = top.next().getFoldersByName(name);
  return it.hasNext() ? it.next() : null;
}

/** 환자를 고르면: 항목별 등록 장수와 동의서 O/X */
function getPatientDocs_(p) {
  p = docPerson_(p);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const { ss } = ensureStorage_();
    return syncDocRow_(ss, p, true);
  } finally {
    lock.releaseLock();
  }
}

/** 사진 1장 저장 { id, person:{name,birth,ltcNo}, item, stamp:'2026-12-25_143022', data:'data:image/jpeg;base64,…', more:뒤에 더 있음 } */
function savePatientPhoto_(a) {
  const p = docPerson_(a && a.person);
  if (DOC_PHOTOS.indexOf(a.item) < 0) throw new Error('알 수 없는 사진 항목입니다.');
  if (!a.id || !/^\d{4}-\d{2}-\d{2}_\d{6}$/.test(String(a.stamp || ''))) throw new Error('사진 정보가 올바르지 않습니다.');
  const m = String(a.data || '').match(/^data:image\/jpeg;base64,(.+)$/);
  if (!m) throw new Error('사진 파일이 올바르지 않습니다.');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const { ss } = ensureStorage_();
    const box = patientFolder_(p, true);
    // 같은 사진을 다시 보낸 경우(신호 끊김)는 건너뛰고, 같은 시각의 다른 사진이면 -2, -3을 붙임
    const base = [a.item, p.name, a.stamp].join('_');
    let name = base + '.jpg', done = false;
    for (let n = 2; ; n++) {
      const it = box.getFilesByName(name);
      if (!it.hasNext()) break;
      if (it.next().getDescription() === String(a.id)) { done = true; break; }
      name = base + '-' + n + '.jpg';
    }
    if (!done) {
      const file = box.createFile(Utilities.newBlob(Utilities.base64Decode(m[1]), 'image/jpeg', name));
      file.setDescription(String(a.id));
    }
    if (a.more) return { ok: true }; // 같은 환자 사진이 더 오면 O/X는 마지막 장에서 한 번만 맞춤
    return syncDocRow_(ss, p);
  } finally {
    lock.releaseLock();
  }
}

/** 현황 시트 파일 (없으면 「업무기록지」 폴더에 만듦). ss = 동의서 기록이 있는 기록부 */
function getDocsSheet_(ss) {
  const id = props_().getProperty('DOCS_SHEET_ID');
  let book;
  if (id) {
    try { book = SpreadsheetApp.openById(id); }
    catch (e) { throw new Error('환자서류현황 시트를 열 수 없습니다. 관리자에게 알려 주세요.'); }
  } else {
    book = SpreadsheetApp.create(DOCS_SHEET);
    DriveApp.getFileById(book.getId()).moveTo(hubFolder_());
    book.getSheets()[0].setName(DOCS_SHEET);
    props_().setProperty('DOCS_SHEET_ID', book.getId());
  }
  const sh = book.getSheetByName(DOCS_SHEET) || book.getSheets()[0];
  if (sh.getLastRow() > 0) return sh;
  sh.getRange(1, 1, 1, DOC_HEADERS.length).setValues([DOC_HEADERS]);
  sh.setFrozenRows(1);
  sh.getRange('1:1').setFontWeight('bold').setBackground('#e8f0fe');
  // 처음 만들 때: 지금까지 받은 동의서를 모두 옮겨 적음
  const people = {};
  consentRows_(ss).forEach(c => {
    if (!c.name) return;
    const key = c.name + '|' + c.birth, cur = people[key] || (people[key] = { name: c.name, birth: c.birth, ltcNo: '', forms: [] });
    if (c.ltcNo) cur.ltcNo = c.ltcNo;
    cur.forms.push(c.form);
  });
  const now = nowText_();
  const rows = Object.keys(people).map(k => {
    const p = people[k];
    return DOC_HEADERS.map(h => {
      if (h === '이름') return safeCell_(p.name);
      if (h === '생년월일') return safeCell_(p.birth);
      if (h === '장기요양번호') return safeCell_(p.ltcNo);
      if (h === '환자폴더') return '';
      if (h === '최근수정') return now;
      return p.forms.some(f => consentCol_(f) === h) ? 'O' : 'X';
    });
  });
  if (rows.length) {
    sh.getRange(2, 1, rows.length, DOC_HEADERS.length).setNumberFormat('@').setValues(rows).setFontColors(rows.map(oxColors_));
  }
  return sh;
}
function oxColors_(row) { return row.map(v => v === 'O' ? '#188038' : v === 'X' ? '#c5221f' : '#000000'); }
function nowText_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss'); }

/** '동의서' 탭의 모든 줄 → [{name, birth, ltcNo, form}] */
function consentRows_(ss) {
  const sh = ss.getSheetByName(CONSENT_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  const values = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getDisplayValues();
  const at = (row, h) => { const i = values[0].indexOf(h); return i >= 0 ? String(row[i] || '').trim() : ''; };
  return values.slice(1).map(row => ({ name: at(row, '성명'), birth: at(row, '생년월일'),
    ltcNo: ltcText_(at(row, '장기요양인정번호')), form: at(row, '서식') || DOC_CONSENTS[0] }));
}

/** 환자 한 분의 줄을 실제 상태(폴더의 사진 + 동의서 기록)에 맞춤.
 *  onlyLook: 등록된 것이 하나도 없고 줄도 없으면 새 줄을 만들지 않음 */
function syncDocRow_(ss, p, onlyLook) {
  const name = String(p.name).trim(), birth = String(p.birth || '').trim();
  const sh = getDocsSheet_(ss);
  const header = ensureHeaders_(sh, DOC_HEADERS);
  const iName = header.indexOf('이름'), iBirth = header.indexOf('생년월일');

  const counts = {};
  DOC_PHOTOS.forEach(k => { counts[k] = 0; });
  const box = patientFolder_({ name: name, birth: birth }, false);
  if (box) {
    const it = box.getFiles();
    while (it.hasNext()) { const k = it.next().getName().split('_')[0]; if (k in counts) counts[k]++; }
  }
  const consents = consentRows_(ss).filter(c => c.name === name && c.birth === birth);

  const last = sh.getLastRow();
  const all = last > 1 ? sh.getRange(2, 1, last - 1, header.length).getDisplayValues() : [];
  const at = all.findIndex(r => r[iName].trim() === name && r[iBirth].trim() === birth);
  const row = at >= 0 ? all[at].slice() : header.map(() => '');
  const get = h => row[header.indexOf(h)];
  const set = (h, v) => { row[header.indexOf(h)] = v; };

  set('이름', name);
  set('생년월일', birth);
  const ltc = ltcText_(p.ltcNo) || get('장기요양번호') || consents.map(c => c.ltcNo).filter(Boolean).pop() || '';
  set('장기요양번호', ltc);
  DOC_CONSENTS.forEach(k => {
    const h = consentCol_(k), had = /^[oOㅇ○]$/.test(String(get(h)).trim());
    set(h, had || consents.some(c => c.form === k) ? 'O' : 'X');
  });
  DOC_PHOTOS.forEach(k => set(k, counts[k] ? 'O' : 'X'));
  set('환자폴더', box ? box.getUrl() : '');

  const changed = at < 0 || row.some((v, i) => v !== all[at][i]);
  const any = row.indexOf('O') >= 0;
  if (changed && (at >= 0 || any || !onlyLook)) {
    set('최근수정', nowText_());
    const out = row.map(safeCell_);
    sh.getRange(at >= 0 ? at + 2 : last + 1, 1, 1, out.length).setNumberFormat('@').setValues([out]).setFontColors([oxColors_(out)]);
  }
  const consentOX = {};
  DOC_CONSENTS.forEach(k => { consentOX[k] = get(consentCol_(k)); });
  return { ok: true, name: name, birth: birth, ltcNo: ltc, counts: counts, consents: consentOX,
    folderUrl: box ? box.getUrl() : '', sheetUrl: sh.getParent().getUrl() };
}


/* =====================================================================
 *  자원연계 — 환자카드에서 고른 연계를 센터 「연계의뢰 대상자 명단」 시트의 해당 탭에 한 줄 적음
 *  - 열은 이름으로 찾음 (열 순서를 바꿔도 되지만, 열 이름을 바꾸면 아래 표도 고쳐야 함)
 *  - 이미 적힌 줄·수식·체크박스는 건드리지 않고, 마지막 줄 다음의 빈 줄에만 적음
 *  - 진행 상태(연계·대기·종결 등)는 지금처럼 시트에서 고치면 환자카드의 연계 내역에 그대로 보임
 *  - 같은 의뢰를 다시 보내도(신호 끊김) 두 번 적지 않도록 기록부의 '자원연계' 탭에 기록ID를 남김
 * ===================================================================== */
const LINK_BOOK_ID = '1G3H-VGYDilMwvR8RDVqxvOmjdaLzFw3XIBZhYy67dL8';
const LINK_LOG = '자원연계';
const LINK_LOG_HEADERS = ['기록ID', '등록시각', '작성자', '이름', '생년월일', '종류', '서비스', '시트탭', '줄'];
// name·birth·status·date·service·reason·author: 그 탭의 열 이름 (공백·줄바꿈은 무시)
const LINK_TABS = {
  '건강리더': { tab: '리더.지킴이 연계', no: 'no', name: '이름', birth: '생년원일', status: '연계여부', date: '작성일', reason: '연계사유', author: '작성자' },
  '홍반장': { tab: '홍반장', no: '번호', name: '성명', birth: '생년월일-뒷첫자리', status: '연계여부', date: '서비스일', service: '연계서비스', reason: '특이사항', author: '작성자' },
  '작업치료': { tab: '작업치료', no: 'no', name: '성명', birth: '생년월일', status: '연계결과', date: '작성일', reason: '의뢰사유', author: '작성자' },
  '구강연계': { tab: '통돌연계', no: 'no', name: '성명', birth: '생년월일', status: '연계결과', date: '연계일자', service: '연계서비스', reason: '의뢰사유', author: '작성자' },
  '후원품': { tab: '후원품', no: 'no', name: '성명', birth: '생년월일', status: '연계결과', date: '연계일', service: '연계서비스', reason: '의뢰사유', author: '작성자' },
  '전기장판': { tab: '전기장판 후원', name: '대상자이름', birth: '생년월일', reason: '후원사유', author: '기타' }
};
function squash_(v) { return String(v == null ? '' : v).replace(/\s/g, ''); }

/** 탭과 열 위치 { sh, top:제목 줄, col:{열이름: 번호} } */
function linkTab_(book, t) {
  const sh = book.getSheetByName(t.tab);
  if (!sh) throw new Error('「연계의뢰 대상자 명단」 시트에 "' + t.tab + '" 탭이 없습니다.');
  const rows = sh.getRange(1, 1, 3, sh.getLastColumn()).getDisplayValues();
  const i = rows.findIndex(r => r.some(v => squash_(v) === t.name));
  if (i < 0) throw new Error('"' + t.tab + '" 탭에서 "' + t.name + '" 열을 찾지 못했습니다. 열 이름이 바뀌었는지 확인해 주세요.');
  const col = {};
  rows[i].forEach((v, k) => { const h = squash_(v); if (h && !col[h]) col[h] = k + 1; });
  return { sh: sh, top: i + 1, col: col };
}

/** 그 환자의 연계 내역 { name, birth } → 탭 전체에서 이름(+생년월일)이 같은 줄 */
function getLinks_(p) {
  const name = intakeName_(p && p.name), birth = String((p && p.birth) || '');
  if (!name) throw new Error('이름을 입력해 주세요.');
  const book = SpreadsheetApp.openById(LINK_BOOK_ID);
  const out = [], failed = [];
  Object.keys(LINK_TABS).forEach(kind => {
    const t = LINK_TABS[kind];
    let x;
    try { x = linkTab_(book, t); } catch (e) { failed.push(t.tab); return; }
    const last = x.sh.getLastRow();
    if (last <= x.top) return;
    x.sh.getRange(x.top + 1, 1, last - x.top, x.sh.getLastColumn()).getDisplayValues().forEach(row => {
      const at = h => h && x.col[h] ? String(row[x.col[h] - 1] || '').trim() : '';
      if (intakeName_(at(t.name)) !== name) return;
      const b = intakeBirth_(at(t.birth));
      if (b && birth && b !== birth) return; // 이름만 같은 다른 분
      const service = kind === '전기장판' ? '전기장판' : at(t.service);
      out.push({ kind: kind === '전기장판' ? '후원품' : kind === '구강연계' && !/구강|다학제/.test(service) ? '통합돌봄' : kind,
        service: service, status: at(t.status), date: at(t.date), reason: at(t.reason), author: at(t.author), sure: !!(b && birth) });
    });
  });
  return { links: out, failed: failed, sheetUrl: book.getUrl() };
}

/** 연계 의뢰 1건 { id, kind, name, birth, author, phone, addr, reason, service, guardian, sex, grade, living, disease, callable, given, giver } */
function saveLink_(a) {
  a = a || {};
  const name = String(a.name || '').trim(), birth = String(a.birth || '');
  if (!a.id || !name) throw new Error('이름을 입력해 주세요.');
  if (!String(a.author || '').trim()) throw new Error('작성자를 입력해 주세요.');
  const kind = a.kind === '후원품' && a.service === '전기장판' ? '전기장판' : a.kind;
  const t = LINK_TABS[kind];
  if (!t) throw new Error('연계 종류를 골라 주세요.');
  if ((kind === '홍반장' || kind === '후원품') && !a.service) throw new Error('서비스를 골라 주세요.');

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const { ss } = ensureStorage_();
    let log = ss.getSheetByName(LINK_LOG);
    if (!log) {
      log = ss.insertSheet(LINK_LOG);
      log.getRange(1, 1, 1, LINK_LOG_HEADERS.length).setValues([LINK_LOG_HEADERS]);
      log.setFrozenRows(1);
      log.getRange('1:1').setFontWeight('bold').setBackground('#e8f0fe');
    }
    const book = SpreadsheetApp.openById(LINK_BOOK_ID);
    if (findRowById_(log, a.id)) return { ok: true, duplicate: true, tab: t.tab, sheetUrl: book.getUrl() };

    const x = linkTab_(book, t), sh = x.sh;
    // 사람이 적은 마지막 줄 찾기 (미리 채워 둔 번호·수식·체크박스는 빈 줄로 봄)
    const n = Math.max(sh.getLastRow() - x.top, 0);
    const watch = [t.name, t.author, t.service, t.reason, '주소', '대상자주소', '연락처'].filter(h => h && x.col[h]).map(h => x.col[h] - 1);
    const body = n ? sh.getRange(x.top + 1, 1, n, sh.getLastColumn()).getDisplayValues() : [];
    let used = body.length;
    while (used > 0 && !watch.some(k => String(body[used - 1][k]).trim())) used--;
    const r = x.top + used + 1;
    if (r > sh.getMaxRows()) sh.insertRowAfter(sh.getMaxRows());

    const cells = linkCells_(kind, a, name, birth);
    const noCol = t.no && x.col[t.no];
    if (noCol && !String((body[used] || [])[noCol - 1] || '').trim()) {
      cells[t.no] = used ? (Number(body[used - 1][noCol - 1]) || used) + 1 : 1;
    }
    const wrote = [];
    try {
      Object.keys(cells).forEach(h => {
        const v = cells[h];
        if (v === '' || v == null || !x.col[h]) return;
        const cell = sh.getRange(r, x.col[h]);
        wrote.push(cell);
        if (typeof v === 'object') cell.setNumberFormat('yyyy-mm-dd').setValue(v.date);
        else cell.setValue(typeof v === 'string' ? safeCell_(v) : v);
      });
      if (kind === '건강리더' && x.col['나이(만)'] && birth) {
        const cell = sh.getRange(r, x.col['나이(만)']);
        wrote.push(cell);
        cell.setFormula('=DATEDIF(' + sh.getRange(r, x.col[t.birth]).getA1Notation() + ', TODAY(), "Y")');
      }
      SpreadsheetApp.flush(); // 시트의 입력 규칙에 걸리면 여기서 오류
    } catch (e) {
      wrote.forEach(cell => { try { cell.clearContent(); } catch (e2) {} }); // 반만 적힌 줄이 남지 않게
      throw new Error('"' + t.tab + '" 탭에 적지 못했습니다: ' + (e && e.message || e));
    }
    const row = [a.id, nowText_(), a.author, name, birth, a.kind, a.service || '', t.tab, String(r)].map(safeCell_);
    log.getRange(log.getLastRow() + 1, 1, 1, row.length).setNumberFormat('@').setValues([row]);
    return { ok: true, tab: t.tab, row: r, sheetUrl: book.getUrl() };
  } finally {
    lock.releaseLock();
  }
}

/** 탭마다 쓰던 방식 그대로 (생년월일 모양, 날짜 모양, 처음 상태 '대기' 등) */
function linkCells_(kind, a, name, birth) {
  const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const short = birth ? birth.slice(2).replace(/-/g, '') : '';
  const six = /^0/.test(short) ? "'" + short : short; // 450312
  const text = v => String(v || '').trim();
  const phone = text(a.phone), addr = text(a.addr), reason = text(a.reason), author = text(a.author);
  if (kind === '건강리더') {
    return { '의뢰처': '부천시민의원', '작성일': { date: now }, '작성자': author, '이름': name, '생년원일': birth ? { date: birth } : '',
      '성별': text(a.sex), '요양등급': text(a.grade).replace(/^([1-5])등급$/, '$1'), '거주': text(a.living), '연락처': phone, '주소': addr,
      '연계사유': reason, '질환및특이사항': text(a.disease), '연계여부': '대기' };
  }
  if (kind === '홍반장') {
    const old = birth < '2000';
    const digit = a.sex === '남' ? (old ? '1' : '3') : a.sex === '여' ? (old ? '2' : '4') : '';
    return { '작성자': author, '성명': name, '생년월일-뒷첫자리': birth ? birth.replace(/-/g, '.') + (digit ? '-' + digit : '') : '',
      '주소': addr, '보호자': text(a.guardian), '보호자전화번호': phone, '통화가능여부': a.callable === '가능' ? true : '',
      '연계여부': '대기', '연계서비스': text(a.service), '특이사항': reason };
  }
  if (kind === '작업치료') {
    return { '작성일': "'" + now.slice(2).replace(/-/g, '.'), '작성자': author, '성명': name, '생년월일': six, '보호자': text(a.guardian),
      '연락처': phone, '주소': addr, '의뢰사유': reason, '연계결과': '대기' };
  }
  if (kind === '구강연계') {
    const gu = addr.match(/원미구|소사구|오정구/);
    return { '작성자': author, '성명': name, '지역': gu ? gu[0] : '', '생년월일': six, '보호자': text(a.guardian), '연락처': phone, '주소': addr,
      '의뢰사유': reason, '연계서비스': '다학제 구강진료', '연계일자': { date: now } };
  }
  if (kind === '전기장판') {
    return { '대상자이름': name, '연락처': phone, '생년월일': birth.replace(/-/g, '.'), '대상자주소': addr, '후원사유': reason,
      '기타': [author, a.given === '전달함' ? '전달함 ' + now : '', text(a.giver) ? '배달 ' + text(a.giver) : ''].filter(Boolean).join(' / ') };
  }
  return { '작성자': author, '성명': name, '생년월일': six, '보호자': text(a.guardian), '연락처': phone, '주소': addr, '의뢰사유': reason,
    '연계서비스': text(a.service), '연계결과': a.given === '전달함' ? '연계' : '', '배달자': text(a.giver), '연계일': a.given === '전달함' ? { date: now } : '' };
}


/* =====================================================================
 *  로그인 — 직원별 이름+비밀번호, 관리자가 계정 관리
 *  - 화면이 서버에 부탁하는 일은 모두 api()를 거치며, 로그인 증표가 없으면 아무 정보도 주지 않음
 *  - 비밀번호는 원문을 저장하지 않음 (소금+SHA-256 여러 번)
 *  - 5번 틀리면 10분 잠금, 증표는 서명되어 위조 불가, 30일 뒤 만료
 *  - 비밀번호를 바꾸거나 계정을 중지하면 그 사람의 기존 증표는 모두 무효
 * ===================================================================== */
const SESSION_DAYS = 30;
const PW_MIN = 6;
const ADMIN_ID = 'admin'; // 관리자 아이디
const API_FNS = { getInitData: getInitData_, getCalendarPeople: getCalendarPeople_, saveDraft: saveDraft_, saveVisit: saveVisit_,
  getPatientCards: getPatientCards_, getTodos: getTodos_, saveTodo: saveTodo_, deleteTodo: deleteTodo_,
  getSmsSignature: getSmsSignature_, saveConsent: saveConsent_,
  getPatientDocs: getPatientDocs_, savePatientPhoto: savePatientPhoto_,
  getLinks: getLinks_, saveLink: saveLink_ };
const ADMIN_FNS = { adminListUsers: adminListUsers_, adminSaveUser: adminSaveUser_, adminDeleteUser: adminDeleteUser_ };

/** 편집기에서 직접 실행할 때만 허용 (웹에서 부르면 거절) */
function ownerOnly_() {
  const a = Session.getActiveUser().getEmail(), e = Session.getEffectiveUser().getEmail();
  if (!a || a !== e) throw new Error('편집기에서만 실행할 수 있습니다.');
}
function props_() { return PropertiesService.getScriptProperties(); }
function usersGet_() { try { return JSON.parse(props_().getProperty('USERS') || '[]'); } catch (e) { return []; } }
function usersPut_(list) { props_().setProperty('USERS', JSON.stringify(list)); }
function secret_() {
  let s = props_().getProperty('AUTH_SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); props_().setProperty('AUTH_SECRET', s); }
  return s;
}
function pwHash_(salt, pw) {
  let h = salt + '|' + pw;
  for (let i = 0; i < 300; i++) h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + salt, Utilities.Charset.UTF_8));
  return h;
}
function setPw_(u, pw) {
  if (String(pw || '').length < PW_MIN) throw new Error('비밀번호는 ' + PW_MIN + '자 이상으로 정해 주세요.');
  u.salt = Utilities.getUuid(); u.hash = pwHash_(u.salt, String(pw)); u.ver = (u.ver || 0) + 1;
}
function randomPw_() { const h = Utilities.getUuid().replace(/-/g, ''); return ('0000000' + parseInt(h.slice(0, 12), 16)).slice(-8); }
/** 계정이 하나도 없으면 관리자 계정을 만들고 임시 비밀번호를 돌려줌 */
function ensureAdmin_() {
  const list = usersGet_();
  const old = list.find(x => x.name === '관리자'); // 예전 이름 → admin
  if (old && !list.some(x => x.name === ADMIN_ID)) { old.name = ADMIN_ID; old.ver = (old.ver || 0) + 1; usersPut_(list); }
  if (list.some(u => u.role === 'admin' && u.active)) return '';
  const pw = randomPw_();
  const u = list.find(x => x.name === ADMIN_ID) || { name: ADMIN_ID };
  u.role = 'admin'; u.active = true; u.mustChange = true; setPw_(u, pw);
  usersPut_(list.filter(x => x !== u).concat(u));
  return pw;
}
/** 관리자 비밀번호를 잊었을 때: 편집기에서 이 함수를 실행 → 실행 로그에 새 임시 비밀번호 */
function resetAdminPassword() {
  ownerOnly_();
  const list = usersGet_();
  let u = list.find(x => x.name === ADMIN_ID);
  if (!u) { u = { name: ADMIN_ID }; list.push(u); }
  u.role = 'admin';
  const pw = randomPw_();
  u.active = true; u.mustChange = true; setPw_(u, pw); usersPut_(list);
  Logger.log('관리자 임시 비밀번호: ' + pw + '  (로그인한 뒤 바로 바꾸세요)');
}

function signTok_(payload) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(payload, secret_()));
}
function makeToken_(u) {
  const p = Utilities.base64EncodeWebSafe(JSON.stringify({ n: u.name, v: u.ver, e: Date.now() + SESSION_DAYS * 864e5 }), Utilities.Charset.UTF_8);
  return p + '.' + signTok_(p);
}
function sameText_(a, b) { // 시간차 공격 방지 비교
  a = String(a); b = String(b);
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}
function checkToken_(t) {
  const parts = String(t || '').split('.');
  if (parts.length !== 2 || !sameText_(signTok_(parts[0]), parts[1])) return null;
  let d;
  try { d = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString('UTF-8')); } catch (e) { return null; }
  if (!d || !(d.e > Date.now())) return null;
  const u = usersGet_().find(x => x.name === d.n);
  if (!u || !u.active || u.ver !== d.v) return null;
  return u;
}
function pubUser_(u) { return { name: u.name, role: u.role, mustChange: !!u.mustChange }; }

/** 로그인 { name, pw } → { token, user } */
function login(req) {
  const name = String((req && req.name) || '').trim(), pw = String((req && req.pw) || '');
  if (!name || !pw) throw new Error('이름과 비밀번호를 입력해 주세요.');
  const cache = CacheService.getScriptCache(), key = 'loginFail_' + Utilities.base64EncodeWebSafe(name.toLowerCase(), Utilities.Charset.UTF_8);
  const fails = +(cache.get(key) || 0);
  if (fails >= 5) throw new Error('비밀번호를 여러 번 틀려 10분 동안 로그인할 수 없습니다. 잠시 후 다시 해 주세요.');
  const u = usersGet_().find(x => x.name.toLowerCase() === name.toLowerCase());
  if (!u || !u.active || !sameText_(pwHash_(u.salt, pw), u.hash)) {
    cache.put(key, String(fails + 1), 600);
    Utilities.sleep(700);
    throw new Error('이름 또는 비밀번호가 맞지 않습니다.' + (fails + 1 >= 3 ? ' (' + (fails + 1) + '/5회)' : ''));
  }
  cache.remove(key);
  return { token: makeToken_(u), user: pubUser_(u) };
}

/** 화면 → 서버 요청은 모두 여기로 { t: 증표, fn, arg } */
function api(req) {
  const u = checkToken_(req && req.t);
  if (!u) throw new Error('LOGIN_REQUIRED');
  const fn = String((req && req.fn) || '');
  if (fn === 'me') return pubUser_(u);
  if (fn === 'changePassword') return changePassword_(u, req.arg || {});
  if (ADMIN_FNS[fn]) {
    if (u.role !== 'admin') throw new Error('관리자만 할 수 있습니다.');
    return ADMIN_FNS[fn](req.arg, u);
  }
  if (!API_FNS[fn]) throw new Error('알 수 없는 요청입니다.');
  return API_FNS[fn](req.arg);
}

function changePassword_(me, a) {
  const list = usersGet_(), u = list.find(x => x.name === me.name);
  if (!sameText_(pwHash_(u.salt, String(a.old || '')), u.hash)) throw new Error('지금 비밀번호가 맞지 않습니다.');
  if (String(a.pw || '') === String(a.old || '')) throw new Error('새 비밀번호를 지금과 다르게 정해 주세요.');
  setPw_(u, a.pw); u.mustChange = false; usersPut_(list);
  return { token: makeToken_(u), user: pubUser_(u) };
}
function adminListUsers_() {
  return usersGet_().map(u => ({ name: u.name, role: u.role, active: !!u.active, mustChange: !!u.mustChange }));
}
/** { name, pw?, role?, active? } — 새 계정은 pw 필수, 비밀번호를 정하면 다음 로그인 때 바꾸게 함 */
function adminSaveUser_(a, me) {
  const name = String((a && a.name) || '').trim();
  if (!/^[가-힣A-Za-z0-9 ._-]{2,20}$/.test(name)) throw new Error('이름은 2~20자(한글·영문·숫자)로 적어 주세요.');
  const list = usersGet_();
  let u = list.find(x => x.name === name) || list.find(x => x.name.toLowerCase() === name.toLowerCase());
  if (!u) { if (!a.pw) throw new Error('새 계정은 비밀번호가 필요합니다.'); u = { name: name, role: 'staff', active: true }; list.push(u); }
  if (a.role === 'admin' || a.role === 'staff') u.role = a.role;
  if (typeof a.active === 'boolean') { u.active = a.active; if (!a.active) u.ver = (u.ver || 0) + 1; }
  if (a.pw) { setPw_(u, a.pw); u.mustChange = u.name !== me.name; }
  if (!list.some(x => x.role === 'admin' && x.active)) throw new Error('관리자가 한 명은 있어야 합니다.');
  usersPut_(list);
  return adminListUsers_();
}
function adminDeleteUser_(name, me) {
  if (name === me.name) throw new Error('지금 로그인한 계정은 지울 수 없습니다.');
  const list = usersGet_().filter(x => x.name !== name);
  if (!list.some(x => x.role === 'admin' && x.active)) throw new Error('관리자가 한 명은 있어야 합니다.');
  usersPut_(list);
  return adminListUsers_();
}
