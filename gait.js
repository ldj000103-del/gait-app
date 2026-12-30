// 걸음 분석 계산 (화면·센서와 분리된 순수 계산 → Node로 테스트 가능)
// 근거: Perry 7장(몸통 움직임은 걸음마다 반복), 20장(시작·끝 가속/감속 구간 제외)

// 기록의 경로 지우기: 활동을 바꾼 기록은 원래 기록(orig)에도 경로가 있어 함께 지움 (되돌려도 안 돌아오게, 법률검토팀)
export function dropRoute(h) { delete h.route; if (h.orig) delete h.orig.route; }
// 최근 keep개만 경로 보관. 경로를 이미 지운 기록에 orig 경로만 남아 있으면 그것도 정리
export function pruneRoutes(hist, keep) { hist.forEach((h, i) => { if (i >= keep || !h.route) dropRoute(h); }); }
// 측정 요약값 (법률 검토 42번): 번호 없이 폰 기록으로 계산한 구간만. hist는 이번 기록 포함, 최신순. 자동 측정·데모는 계산에서 뺌
export function sumTags(hist, rec, first, deleted) {
  const act = h => h.activity ?? 'walk';
  const same = hist.filter(h => !h.autoRec && !h.demo && !h.warnings?.includes('fastGps') && act(h) === act(rec));
  const cads = same.slice(0, 5).filter(h => h.cadence != null && !noStat(h)).map(h => h.cadence);   // 활동을 바꿔 섞인 신호를 다시 센 구간 기록은 값으로 안 씀
  const half = (Math.max(...cads) - Math.min(...cads)) / 2;                 // ±변동폭 = (최대 − 최소) / 2
  return [same.length < 2 ? 'rep1' : same.length < 5 ? 'rep2_4' : 'rep5p',
    rec.cadence != null && cads.length >= 3 && (half <= 2 ? 'cvr2' : half <= 5 ? 'cvr5' : 'cvr5p'), first && 'first', deleted && same.length < 5 && 'del'].filter(Boolean);   // 지운 적 있음은 5회 미만일 때만
}
// 평균·대표 값·비교에서 빼는 기록: 활동을 바꿔 섞인 신호를 다시 센 구간 기록, GPS 속도가 활동 범위를 넘은 기록
export const noStat = h => h.orig?.segs || h.warnings?.includes('fastGps');
// ── 기록 옮기기 파일 (앱을 지웠다 다시 깔 때): 만들기·읽기·합치기. 화면과 저장은 app.js ──
const fileSum = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); return (h >>> 0).toString(16); };   // 깨진 파일을 알아보는 값 (암호 아님)
export const packRecords = data => JSON.stringify({ app: 'stepmirror', v: 1, made: new Date().toISOString(), n: data.history.length, sum: fileSum(JSON.stringify(data)), data });
// 기록 값은 화면 HTML에 그대로 들어가므로 파일에서 온 글자는 태그가 될 수 없게 만듦. diagHtml(측정 정보)만 앱이 만든 태그 그대로일 때 허용
const DIAG_TAGS = /<details><summary>|<\/summary><div class="sub">|<\/div><\/details>/g;
function cleanVal(v, key) {
  if (typeof v === 'string') return key === 'diagHtml' && !/[<>"]/.test(v.replace(DIAG_TAGS, '')) ? v : v.replace(/[<>"]/g, '');
  if (Array.isArray(v)) return v.map(x => cleanVal(x));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cleanVal(x, k)]));
  return v;
}
// 돌려주는 값: { data } 또는 { error: 'other'(우리 파일 아님) | 'new'(더 새 버전 파일) | 'broken'(잘리거나 바뀜) }
export function unpackRecords(text) {
  let f; try { f = JSON.parse(text); } catch { return { error: /^\s*\{"app":"stepmirror"/.test(text) ? 'broken' : 'other' }; }
  if (f?.app !== 'stepmirror') return { error: 'other' };
  if (f.v > 1) return { error: 'new' };
  const d = f.data, okDate = h => { const t = Date.parse(h?.date); return t && new Date(t).toISOString() === h.date; };
  if (!Array.isArray(d?.history) || d.history.length !== f.n || fileSum(JSON.stringify(d)) !== f.sum || !d.history.every(okDate)) return { error: 'broken' };
  return { data: cleanVal(d) };
}
export const noRoute = h => { h = { ...h, ...(h.orig ? { orig: { ...h.orig } } : {}) }; dropRoute(h); return h; };   // 경로만 뺀 사본
// 지금 있는 기록(have)의 값은 하나도 바꾸거나 빼지 않음. 같은 측정(date가 같음)은 건너뜀. 직접·자동 기록 각각 cap개까지만 최신 순으로 넣음
// 경로: 위치 동의(loc)가 없으면 넣지 않고 개수만 셈(noLoc). 동의한 뒤 같은 파일을 다시 부르면 경로가 없는 같은 기록에 경로만 채움(routes). 최근 routeKeep개만 보관 (법률검토팀 12/31)
export function mergeRecords(have, add, cap, loc, routeKeep) {
  const mine = new Map(have.map(h => [h.date, h])), room = { false: cap, true: cap }, fill = new Map(), put = [];
  for (const h of have) room[!!h.autoRec]--;
  let dup = 0, full = 0, noLoc = 0;
  for (const h of [...add].sort((a, b) => new Date(b.date) - new Date(a.date))) {
    const m = mine.get(h.date);
    if (m) { dup++; if (h.route && !m.route) loc ? fill.set(h.date, h.route) : noLoc++; continue; }
    if (room[!!h.autoRec] <= 0) { full++; continue; }
    if (h.route && !loc) noLoc++;
    mine.set(h.date, h); room[!!h.autoRec]--; put.push(loc ? h : noRoute(h));
  }
  const hist = [...have, ...put].sort((a, b) => new Date(b.date) - new Date(a.date)).map((h, i) => {
    const r = fill.get(h.date); if (i >= routeKeep) { fill.delete(h.date); return h.route || h.orig?.route ? noRoute(h) : h; }
    return r ? { ...h, route: r, ...(h.orig ? { orig: { ...h.orig, route: r } } : {}) } : h; });   // orig에도: 활동을 되돌려도 경로가 남게
  return { hist, added: put.length, dup, full, noLoc, routes: fill.size };
}
export const HZ = 50;          // 분석용 재샘플링 주기
const TRIM_S = 2;              // 시작·끝에서 버리는 시간 (Perry 20장: 앞뒤 2m 제외)
const ACTIVE_STD = 0.6;        // m/s², 이보다 흔들리면 '걷는 중'으로 봄 (현장 보정 필요)

// samples: [{t: ms, x, y, z}] (중력 포함 가속도, m/s²) → 50Hz 등간격 크기 배열
export function resample(samples, hz = HZ) {
  const t0 = samples[0].t, tEnd = samples[samples.length - 1].t;
  const n = Math.floor(((tEnd - t0) / 1000) * hz);
  const mag = samples.map(s => Math.hypot(s.x, s.y, s.z));
  const out = new Float64Array(n);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const t = t0 + (i * 1000) / hz;
    while (j < samples.length - 2 && samples[j + 1].t < t) j++;
    const a = samples[j], b = samples[j + 1];
    const f = b.t === a.t ? 0 : (t - a.t) / (b.t - a.t);
    out[i] = mag[j] + (mag[j + 1] - mag[j]) * Math.min(Math.max(f, 0), 1);
  }
  return out;
}

function movingAvg(x, w) {
  const out = new Float64Array(x.length);
  let s = 0;
  for (let i = 0; i < x.length; i++) {
    s += x[i];
    if (i >= w) s -= x[i - w];
    out[i] = s / Math.min(i + 1, w);
  }
  return out;
}

// 1초 창의 표준편차가 기준을 넘는 구간들 [[시작, 끝], …] (0.5초 넘게 멈추면 끊김). 가장 긴 구간 = 케이던스·GPS를 보는 구간
export function activeSegments(x, hz = HZ) {
  const w = hz, half = w >> 1, on = new Uint8Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const a = Math.max(0, i - half), b = Math.min(x.length, i + half);
    let m = 0;
    for (let k = a; k < b; k++) m += x[k];
    m /= b - a;
    let v = 0;
    for (let k = a; k < b; k++) v += (x[k] - m) ** 2;
    on[i] = Math.sqrt(v / (b - a)) > ACTIVE_STD ? 1 : 0;
  }
  const segs = []; let start = -1, gap = 0;
  for (let i = 0; i <= x.length; i++) {
    if (i < x.length && on[i]) { if (start < 0) start = i; gap = 0; }
    else if (start >= 0 && (++gap > hz / 2 || i === x.length)) {   // 0.5초 넘게 멈추면 끊김
      segs.push([start, i - gap + 1]);
      start = -1; gap = 0;
    }
  }
  return segs;
}

function autocorr(x, maxLag) {
  const n = x.length;
  let m = 0;
  for (const v of x) m += v;
  m /= n;
  const d = x.map(v => v - m);
  let v0 = 0;
  for (const v of d) v0 += v * v;
  const ac = new Float64Array(maxLag + 1);
  for (let L = 0; L <= maxLag; L++) {
    let s = 0;
    for (let i = 0; i + L < n; i++) s += d[i] * d[i + L];
    ac[L] = s / v0 * (n / (n - L));    // 겹치는 길이 보정
  }
  return ac;
}

// 국소 최대점의 위치를 포물선 보간으로 소수점까지 (해상도 0.02초 → 약 0.002초)
function refinePeak(ac, i) {
  const a = ac[i - 1], b = ac[i], c = ac[i + 1];
  const den = a - 2 * b + c;
  return den === 0 ? i : i + 0.5 * (a - c) / den;
}

function peakNear(ac, center, tol) {
  const lo = Math.max(1, Math.round(center * (1 - tol))), hi = Math.min(ac.length - 2, Math.round(center * (1 + tol)));
  let best = -1;
  for (let i = lo; i <= hi; i++) if (ac[i] > ac[i - 1] && ac[i] >= ac[i + 1] && (best < 0 || ac[i] > ac[best])) best = i;
  return best;
}

// position: 'pocket'(허벅지) | 'waist'(허리) | 'hand'(손) — 신호 모양이 위치마다 다름
// 허리: 걸음마다 비슷한 봉우리(Perry 7장) / 허벅지: 같은 다리가 돌아오는 '한 보행 주기'마다 봉우리
// activity: 'walk' | 'run' — 달리기는 케이던스 범위로 한 걸음/한 주기를 가름
const RUN_MIN = 120, RUN_MAX = 230, AMBIG_MIN = 103;   // 달리기 케이던스로 볼 범위 (걸음/분). 이 범위에선 한 걸음·한 주기 해석이 겹치지 않음
export function analyzeWalk(samples, { position = 'pocket', activity = 'walk' } = {}) {
  const run = activity === 'run';
  const warnings = [];
  const totalS = (samples[samples.length - 1].t - samples[0].t) / 1000;
  if (samples.length < 50 || totalS < 8) return { error: 'tooShort', totalS };

  const x = movingAvg(resample(samples), 5);          // 0.1초 평활
  const segs = activeSegments(x), [a0, a1] = segs.reduce((m, g) => g[1] - g[0] > m[1] - m[0] ? g : m, [0, 0]);
  if ((a1 - a0) / HZ < 6) return { error: 'noWalk', totalS, activeS: (a1 - a0) / HZ };

  let s = a0 + TRIM_S * HZ, e = a1 - TRIM_S * HZ;
  if ((e - s) / HZ < 6) { s = a0; e = a1; warnings.push('shortWalk'); }
  const seg = x.slice(s, e);
  const maxLag = Math.min(Math.round(2.5 * HZ), seg.length - 2);
  const ac = autocorr(seg, maxLag);

  const peaks = [];
  for (let i = Math.round((run ? 0.25 : 0.3) * HZ); i < ac.length - 1; i++) if (ac[i] > ac[i - 1] && ac[i] >= ac[i + 1]) peaks.push(i);
  if (!peaks.length) return { error: 'irregular', totalS, activeS };
  const top = Math.max(...peaks.map(i => ac[i]));
  const S = peaks.find(i => ac[i] >= 0.85 * top) / HZ;    // 가장 짧은 '강한 반복' 주기

  // S가 한 걸음인지 한 보행 주기(두 걸음)인지 판단
  let stride;
  const half = peakNear(ac, (S / 2) * HZ, 0.15);
  if (run) stride = (60 / S >= RUN_MIN && 60 / S <= RUN_MAX) || position === 'waist' || (60 / S >= AMBIG_MIN && !(half > 0 && ac[half] > 0.25)) ? 2 * S : S;
  // ↑ 60/S가 103~120이면 '걷기 한 걸음(103~120)'과 '달리기 한 주기(206~240)'가 겹침 → 절반(한 걸음)에도 반복이 있을 때만 한 주기로 봄.
  //   양발 충격이 비슷한 주머니 걷기 106을 212로 세던 문제 (K-1A100B97, 데이터분석팀 10/28 211.5). 그 아래(달리기 200 이하)는 그대로: 주머니 달리기는 절반 봉우리가 약할 수 있음
  // ponytail: 103은 '달리기 206 이상은 드묾'에 기댄 값. 양발 같은 주머니 걷기가 103 미만이면 아직 2배로 셀 수 있음 → 시트의 sd 값으로 보정   // S가 한 걸음이면 60/S가 달리기 범위. 허리는 양발 걸음이 똑같이 보여 S가 늘 한 걸음 (허리에 차고 걸은 110을 220으로 세던 문제, 제보 K-37856D5D)
  else if (S < 0.75) stride = 2 * S;                                   // 주기 0.75초 미만 = 한 걸음 (케이던스 160 넘는 보행 주기는 없음)
  else if (half > 0 && ac[half] > 0.25) stride = S;               // 절반 지점에도 반복 → S는 보행 주기
  else if (S > 1.3) stride = S;                                   // 한 걸음 1.3초 초과는 비현실적
  // ponytail: 0.75~1.3초 사이는 위치 정보로만 판단. 허리에 차고 아주 느리게(케이던스 80 미만) 걸으면 틀릴 수 있음 → 실측 데이터로 보정 필요
  else stride = position === 'waist' ? 2 * S : S;

  // 보행 주기 봉우리를 다시 찾아 보간 (더 긴 주기라 오차가 작음)
  const sp = peakNear(ac, stride * HZ, 0.12);
  if (sp > 0) stride = refinePeak(ac, sp) / HZ;
  const regularity = sp > 0 ? ac[sp] : 0;
  const hp = peakNear(ac, (stride * HZ) / 2, 0.15), stepReg = hp > 0 ? ac[hp] : 0;   // 한 걸음 간격의 반복 (위치 짐작용)
  let sd = 0; { let m = 0; for (const v of seg) m += v; m /= seg.length; for (const v of seg) sd += (v - m) ** 2; sd = Math.sqrt(sd / seg.length); }   // 흔들림 세기 (자동 구분용)

  // 걸은 시간·걸음 = 가장 긴 구간 + 다른 구간(8초 이상)마다 그 구간의 빠르기로 다시 센 값. 걸음처럼 반복(regularity ≥ 0.4)되는 구간만 더함
  // (걷다 서다 반복하면 가장 긴 구간만 세던 문제: '24분 쟀는데 299보', K-B8EC7CAB / 빠르기가 다른 구간도 빠지지 않게, 검수팀 10/30)
  // 서서 몸만 움직인 구간은 반복이 약해 빠짐. 케이던스는 가장 긴 구간 값 그대로 (Perry 기준과 비교하는 이어 걸은 값)
  // ponytail: 걸음과 비슷한 박자로 서서 다리를 떨면 걸음으로 들어감(규칙적인 흔들림은 구별 못 함). 8초 미만으로 잠깐씩 옮겨 다닌 걸음은 안 셈
  const cadence = 120 / stride;
  let activeS = (a1 - a0) / HZ, steps = (activeS * cadence) / 60, walkSegs = 1;
  for (const [p, q] of segs) {
    if (p === a0 || q - p < 8 * HZ) continue;                          // 8초: 잘라 다시 셀 때 analyzeWalk의 tooShort(8초 미만)와 맞춤
    const t0 = samples[0].t + (p * 1000) / HZ, t1 = samples[0].t + (q * 1000) / HZ;
    const r = analyzeWalk(samples.filter(o => o.t >= t0 && o.t <= t1), { position, activity });
    if (!r.error && r.regularity >= 0.4) { activeS += r.activeS; steps += (r.activeS * r.cadence) / 60; walkSegs++; }
  }
  steps = Math.round(steps);
  if (regularity < 0.4) warnings.push('irregular');
  if (!run && cadence >= 170) warnings.push('running');
  if (run && cadence < RUN_CAD) warnings.push('walkLike');            // 달리기치고 낮음 → 걷기였거나 측정 오류 가능                   // Neumann 15장: 걷기→달리기 전환 약 180걸음/분
  if (cadence < 80) warnings.push('slow');                         // 느린 걸음은 기기 오차↑ (Mora-Gonzalez 2022, Simonsen 2020)
  if (position === 'hand') warnings.push('hand');

  // 꾸준히 걸은 구간의 시각 (samples의 t 기준, ms) → GPS 거리 계산에 씀
  const steadyFrom = samples[0].t + (s * 1000) / HZ, steadyTo = samples[0].t + (e * 1000) / HZ;
  return { cadence, steps, strideS: stride, activeS, walkSegs, totalS, regularity, stepReg, sd, warnings, steadyFrom, steadyTo };
}

// ── 자동 구분 (검증 안 된 규칙 → 결과에 '참고'·'검증 안 됨'으로 표시) ──
// 걷기/달리기: 달리기 방식 케이던스가 140 이상(walkLike 경고와 같은 선)이고 흔들림도 커야 달리기.
// 케이던스만으로는 '허벅지 달리기'와 '허리 걷기'의 반복 간격이 같아서 흔들림 세기를 함께 봄.
// ponytail: RUN_SD는 가짜 신호로만 맞춘 값 → 실제 기록(시트의 sd 값)으로 보정 필요
export const RUN_CAD = 140, RUN_SD = 3;   // 걸음/분, m/s²
// 빠르게 걸은 분: 1분씩 잘라 그 1분 동안 걸은 걸음 수(= 그 분의 분당 걸음)가 100 이상인 분을 셈. 끝에 남은 1분 미만은 세지 않음
// 100걸음/분 ≈ 중간 강도 3 METs (McAvoy 2021, 21~60세 / Tudor-Locke 2021, 61~85세, 집단 평균)
export function fastMinutes(samples, opts, limit = 100) {
  const t0 = samples[0].t, total = Math.floor((samples[samples.length - 1].t - t0) / 60000);
  let fast = 0;
  for (let k = 0; k < total; k++) {
    const r = analyzeWalk(samples.filter(p => p.t >= t0 + k * 60000 && p.t < t0 + (k + 1) * 60000), opts);
    if (!r.error && r.steps >= limit) fast++;
  }
  return { fastMin: fast, minutes: total };
}

export function guessActivity(samples, position) {
  const pos = position && position !== 'auto' ? position : guessPosition(samples, 'run');   // 위치를 모르면 짐작 (허리면 한 걸음 해석이 달라짐)
  const r = analyzeWalk(samples, { position: pos, activity: 'run' });
  if (r.error) return null;
  return r.cadence >= RUN_CAD && r.sd > RUN_SD ? 'run' : 'walk';
}
// 30초 조각들의 판정(walk/run)으로 전체 활동을 고름: 적은 쪽이 2조각 이상이고 20% 이상일 때만 슬로우 러닝 (20분 걷기 중 2조각이 잘못 잡혀 슬로우 러닝이 되던 문제, 제보 K-37856D5D)
export function mixActivity(labels) {
  const w = labels.filter(Boolean), nRun = w.filter(a => a === 'run').length, nWalk = w.length - nRun, few = Math.min(nRun, nWalk);
  if (!w.length) return null;
  if (few >= 2 && few >= 0.2 * w.length) return 'slowrun';
  return nRun > nWalk ? 'run' : 'walk';
}
// 슬로우 러닝의 '조깅 1분' 구간: 실제로 걸었으면(guessActivity와 같은 기준) 걷기 방식으로 다시 계산 → 한 걸음을 한 주기로 읽어 케이던스가 2배로 나오던 문제 (데이터분석팀 10/27, 230걸음/분 기록 2건)
export function analyzeJog(samples, position) {
  const r = analyzeWalk(samples, { position, activity: 'run' });
  if (r.error || (r.cadence >= RUN_CAD && r.sd > RUN_SD)) return { r, jog: true };
  return { r: analyzeWalk(samples, { position, activity: 'walk' }), jog: false };
}
// sec초씩 자른 조각 [{k, s}] (20초 미만 조각은 버림)
export function chunks(data, sec) {
  const out = [], t0s = data[0].t, tEnd = data[data.length - 1].t;
  let i = 0;                                                               // data는 시각 순서: 조각마다 전체를 훑지 않고 이어서 자름 (3시간 측정, 검수팀)
  for (let k = 0; t0s + k * sec * 1000 <= tEnd; k++) {
    const b = t0s + (k + 1) * sec * 1000, from = i;
    while (i < data.length && data[i].t < b) i++;
    const s = data.slice(from, i);
    if (s.length >= 50 && s[s.length - 1].t - s[0].t >= 20000) out.push({ k, s });
  }
  return out;
}
// 30초 조각 판정 → 이어진 구간 [{type, from, n}] (from·n = 조각 번호·개수). 신호를 못 찾은 조각(null)은 앞 구간에 붙임
// 조각 하나(30초)만 튄 것은 이웃과 합침: 가장 짧게 보여 주는 구간 = 2조각(1분) (건의 예시가 뛰기 1분. 실제 기록으로 아직 못 정한 값, 시트에 구간이 없어서)
export function mergeWalkRun(labels) {
  const L = labels.slice();
  for (let i = 1; i < L.length; i++) L[i] ??= L[i - 1];
  for (let i = L.length - 2; i >= 0; i--) L[i] ??= L[i + 1];
  if (!L.length || !L[0]) return [];
  const runs = [];
  L.forEach((type, i) => { const r = runs.at(-1); if (r?.type === type) r.n++; else runs.push({ type, from: i, n: 1 }); });
  for (let i = 0; i < runs.length && runs.length > 1;) {                    // 앞에서부터: 짧은 조각은 앞 구간에(맨 앞이면 뒤 구간에) 합치고, 같은 활동끼리 이음
    if (runs[i].n > 1) { i++; continue; }
    if (i === 0) { runs[1].from = 0; runs[1].n += 1; runs.shift(); continue; }
    const same = runs[i + 1]?.type === runs[i - 1].type;                    // 양쪽이 같은 활동이면 셋을 잇고, 다르면(오르막·평지·내리막) 앞 구간에만
    runs[i - 1].n += 1 + (same ? runs[i + 1].n : 0); runs.splice(i, same ? 2 : 1); i = Math.max(0, i - 1);
  }
  return runs;
}
// 걷기·뛰기 구간 (건의 K-A374CBFC·K-2A2B1E90): 30초 조각을 guessActivity(케이던스 140·흔들림 3, 검증 안 된 규칙)로 나눠 잇고, 구간마다 그 활동 방식으로 다시 셈
// → { major: 시간이 긴 활동, segs: 구간 목록(둘 다 있을 때만, 없으면 null), main: 많은 쪽 활동의 가장 긴 구간 번호 }
// 속도·거리는 그 구간 GPS가 gpsSpeed 조건(1분·50m)을 넘을 때만, 아니면 비워 둠 (지어내지 않음)
export function walkRunSegs(data, position, gps = []) {
  const labels = []; for (const { k, s } of chunks(data, 30)) labels[k] = guessActivity(s, position);
  const runs = mergeWalkRun(Array.from(labels, x => x ?? null));
  const major = labels.filter(x => x === 'run').length > labels.filter(x => x === 'walk').length ? 'run' : 'walk';   // 합치기 전 조각 수로
  if (runs.length < 2) return { major, segs: null };
  const t0 = data[0].t, tEnd = data[data.length - 1].t, segs = [];
  for (const [i, r] of runs.entries()) {
    const from = t0 + r.from * 30000, to = i === runs.length - 1 ? tEnd + 1 : t0 + (r.from + r.n) * 30000;
    const res = analyzeWalk(data.filter(p => p.t >= from && p.t < to), { position, activity: r.type });
    if (res.error) return { major, segs: null };                           // 한 구간이라도 못 세면 구간 화면을 보여 주지 않음
    const first = i === 0, last = i === runs.length - 1, sFrom = first ? res.steadyFrom : from, sTo = last ? res.steadyTo : to;   // 시작·끝 4초(앞뒤 2초씩)는 측정 맨 처음과 맨 끝에만 뺌. 구간 안쪽 경계는 멈추는 곳이 아니라서 그대로 씀
    const d = gpsSpeed({ ...res, steadyFrom: sFrom, steadyTo: sTo }, gps, (sTo - sFrom) / 1000);
    segs.push({ type: r.type, fromMs: from - t0, durS: (Math.min(to, tEnd) - from) / 1000, cadence: res.cadence, steps: res.steps, activeS: res.activeS, regularity: res.regularity, sd: res.sd, speed: d.speed ?? null, distance: d.distance ?? null, stepLength: d.stepLength ?? null, steadyFrom: sFrom, steadyTo: sTo, from, to, gps: d });
  }
  const main = segs.reduce((m, s, i) => s.type === major && (m < 0 || s.durS > segs[m].durS) ? i : m, -1);
  return { major, segs, main };
}
// 휴대폰 위치: 화면이 하늘을 보면 손, 아니면 허벅지(같은 다리 주기만 강함) / 허리(걸음마다 비슷, Perry 7장)
// ponytail: 0.7·0.5 기준은 검증 안 됨. 손을 옆에 늘어뜨리고 걸으면 손으로 못 알아봄
export function guessPosition(samples, activity) {
  let x = 0, y = 0, z = 0;
  for (const p of samples) { x += p.x; y += p.y; z += p.z; }
  if (Math.abs(z) / (Math.hypot(x, y, z) || 1) > 0.7) return 'hand';
  const r = analyzeWalk(samples, { position: 'pocket', activity });
  if (r.error || !r.regularity) return 'pocket';
  return r.stepReg / r.regularity > 0.5 ? 'waist' : 'pocket';
}

const GPS_MIN_S = 60, GPS_MIN_M = 50, GPS_MAX_ACC = 20;
function haversine(a, b) {
  const R = 6371000, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// 경로 지도의 km 표시: [[위도, 경도], …] 경로를 따라 누적 거리가 1km(10km 넘으면 2km)마다 되는 지점 → [[위도, 경도, km], …]
export function routeMarks(pts) {
  const seg = pts.slice(1).map((p, i) => haversine({ lat: pts[i][0], lon: pts[i][1] }, { lat: p[0], lon: p[1] }));
  const total = seg.reduce((s, d) => s + d, 0), step = total > 10000 ? 2000 : 1000, out = [];
  let done = 0, next = step;
  seg.forEach((d, i) => {
    while (d > 0 && done + d >= next) { const f = (next - done) / d, a = pts[i], b = pts[i + 1];
      out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, next / 1000]); next += step; }
    done += d;
  });
  return out;
}

// points: [{t: ms(samples와 같은 시계), lat, lon, acc(m)}] → 꾸준히 걸은 구간의 GPS 속도
// 위치 떨림이 거리로 쌓이지 않게 10초씩 묶어 평균 낸 점들을 이음
// ponytail: 10초보다 짧게 꺾이는 길은 모서리가 잘려 조금 짧게 나옴 → 필요하면 칼만 필터·도플러 속도로 교체
const GPS_BLOCK_MS = 10000;
function blockPath(pts) {
  const blocks = [];
  for (const p of pts) {
    const b = (blocks[Math.floor((p.t - pts[0].t) / GPS_BLOCK_MS)] ??= { t: 0, lat: 0, lon: 0, n: 0 });
    b.t += p.t; b.lat += p.lat; b.lon += p.lon; b.n++;
  }
  const c = blocks.filter(Boolean).map(b => ({ t: b.t / b.n, lat: b.lat / b.n, lon: b.lon / b.n }));
  let dist = 0;
  for (let i = 1; i < c.length; i++) dist += haversine(c[i - 1], c[i]);
  const accs = pts.map(p => p.acc).sort((a, b) => a - b);
  return { dist, durS: c.length > 1 ? (c[c.length - 1].t - c[0].t) / 1000 : 0, medAcc: accs[accs.length >> 1], blocks: c.length };
}
// 12분 달리기 테스트: 기간 안의 GPS 점 전체로 달린 거리 (멈춘 구간도 포함)
export function gpsDistance(points) {
  const pts = points.filter(p => p.acc <= GPS_MAX_ACC);
  if (pts.length < 2) return null;
  const r = blockPath(pts);
  return r.blocks < 2 ? null : r;
}
// 이동 수단 의심 (민원 11/05): GPS 속도가 활동 범위를 넘는지 1분씩 봄. 걷기 보통 2.5 m/s 이하, 달리기 2.5~10 m/s (Neumann 16장, p.774)
// 튀는 위치 한 번에 걸리지 않게: 절반 이상이 limit을 넘거나, 10 m/s를 넘는 1분이 2번 이상일 때만. 넘으면 그 1분들의 중간값, 아니면 null
// ponytail: 기록 전체에 표시만 함. 차 구간만 잘라 내려면 실제 차 원본으로 구간 판정을 검증한 뒤에. GPS를 안 쓴 측정·10 m/s 아래로 느린 차(달리기 설정)는 못 잡음
export function gpsFast(points, limit) {
  const good = points.filter(p => p.acc <= GPS_MAX_ACC), speeds = [];
  for (let i = 0; i < good.length;) {
    let j = i; while (j < good.length && good[j].t - good[i].t < 60000) j++;
    const r = blockPath(good.slice(i, j));
    if (r.durS >= 30) speeds.push(r.dist / r.durS);
    i = j;
  }
  const over = speeds.filter(v => v > limit).sort((a, b) => a - b);
  return over.length && (over.length >= speeds.length / 2 || speeds.filter(v => v > 10).length >= 2) ? over[Math.floor(over.length / 2)] : null;
}
// 걸음을 잰 구간(steadyFrom~steadyTo) 안에서 넘으면 기록 전체 표시, 구간 밖에서만 넘으면 값은 그대로 두고 알리기만 (실제 원본: 걷기 8분 + 조용한 차 4분, 걸음은 걷기에서만 잡힘)
export function gpsFastCheck(rec, points, limit) {
  const inside = rec.steadyFrom != null ? points.filter(p => p.t >= rec.steadyFrom && p.t <= rec.steadyTo) : points;
  const fast = gpsFast(inside, limit);
  return fast != null ? { fast } : rec.steadyFrom != null && gpsFast(points, limit) != null ? { part: true } : {};
}
export function gpsSpeed(result, points, windowS = null) {
  if (result.error) return { gpsError: 'noWalk' };
  const pts = points.filter(p => p.acc <= GPS_MAX_ACC && p.t >= result.steadyFrom && p.t <= result.steadyTo);
  if (pts.length < 2) return { gpsError: 'noFix' };
  const { dist, durS, medAcc } = blockPath(pts);
  const span = (pts[pts.length - 1].t - pts[0].t) / 1000, longEnough = windowS == null ? durS >= GPS_MIN_S : windowS >= GPS_MIN_S && span >= windowS * 0.9 && pts.reduce((h, p, i) => i ? h + Math.max(0, (p.t - pts[i - 1].t) / 1000 - 2) : h, 0) <= windowS * 0.1;   // windowS: 걷기·뛰기 구간 길이. 조건은 그대로 1분: 10초 묶음 가운데끼리 재면 실제 1분이 약 50초로 나와서 실제 길이로 보고, 앞뒤 빠진 곳(span)과 중간 빈 시간(점 간격 − 2초의 합, GPS는 1초마다)이 구간의 10% 안일 때만
  if (!longEnough || !durS || dist < GPS_MIN_M) return { gpsError: 'tooShort', gpsDurS: durS, gpsDist: dist, medAcc };
  const speed = dist / durS;
  // 거리는 걸은 구간 전체로 환산 (출발·멈춤 포함 시간 × 꾸준한 속도라 약간 길게 나올 수 있음)
  return { speed, stepLength: speed * 60 / result.cadence, distance: speed * result.activeS, gpsDurS: durS, medAcc };
}

// 걸은 거리를 알 때: 걷는 속도·걸음 길이 (센서가 잰 '걷는 시간' 기준이라 참고값)
export function withDistance(result, distanceM) {
  if (!distanceM || result.error) return {};
  const speed = distanceM / result.activeS;
  return { speed, stepLength: distanceM / result.steps, walkRatio: (distanceM / result.steps) / result.cadence };
}

// 계단 오르기 (민원팀·아버님 10/28): 기압계 값 [{t, hpa}] → 올라간 높이(m). 오르기만 셈
// 높이 = 국제표준대기 기압 공식 44330·(1 − (p/p0)^0.1903). 2초 평균으로 잡음을 줄이고, 마지막 기준보다 STAIR_STEP_M 넘게 오를 때만 더함(내려가면 기준만 낮춤)
// 걷는 중(같은 2초 가속도 흔들림 ≥ STAIR_MOVE_SD, app.js STILL_SD와 같은 값)일 때만 더하고, 가만히 있을 땐 기준만 따라감 → 날씨로 바뀐 기압·엘리베이터는 빠짐 (검수팀 10/29)
// ponytail: 걸으면서 바뀐 날씨 기압은 여전히 섞임(1hPa/시간 ≈ 10분에 1.4m) → 계단은 짧게 재는 걸 전제
export const STAIR_STEP_M = 0.5, FLOOR_M = 3, STAIR_MOVE_SD = 0.6;   // 한 층 높이는 아파트 보통 값으로 가정 (참고)
export function stairClimb(press, samples) {
  const e = elevation(press, samples);
  return e && { climbM: e.upM, floors: Math.floor(e.upM / FLOOR_M + 0.3) };   // 2.1m부터 1층으로 셈 (층 높이가 2.8~3m라서)
}
// 기압계 높이 변화: 2초 평균이 기준에서 STAIR_STEP_M 넘게 바뀌면 걷는 중일 때만 오른·내려간 높이에 더함 (건의 K-CFED1B60). moves = 더한 변화 [{t, d}] (d: + 오름, − 내림)
export function elevation(press, samples) {
  const p = (press ?? []).filter(x => x.hpa > 300 && x.hpa < 1100);
  if (p.length < 10) return null;
  const B = new Map();                                                     // 1초 칸마다 가속도 크기 합·제곱합·개수
  for (const s of samples ?? []) { const k = Math.floor(s.t / 1000), m = Math.hypot(s.x, s.y, s.z), b = B.get(k) ?? [0, 0, 0]; b[0] += m; b[1] += m * m; b[2]++; B.set(k, b); }
  const moving = t => {                                                  // t 앞 2초의 흔들림 (가속도가 없으면 걷는 중으로 봄)
    if (!samples) return true;
    let a = 0, q = 0, n = 0;
    for (let k = Math.floor(t / 1000) - 2; k <= Math.floor(t / 1000); k++) { const b = B.get(k); if (b) { a += b[0]; q += b[1]; n += b[2]; } }
    return n > 10 && Math.sqrt(Math.max(0, q / n - (a / n) ** 2)) >= STAIR_MOVE_SD;
  };
  const h = p.map(x => 44330 * (1 - (x.hpa / p[0].hpa) ** 0.1903));
  let ref = null, upM = 0, downM = 0, j = 0, sum = 0; const moves = [];
  for (let i = 0; i < p.length; i++) {                                     // 지난 2초 평균
    sum += h[i];
    while (p[i].t - p[j].t > 2000) sum -= h[j++];
    const v = sum / (i - j + 1);
    if (ref == null) ref = v;
    else if (Math.abs(v - ref) >= STAIR_STEP_M) {
      if (moving(p[i].t)) { const d = v - ref; moves.push({ t: p[i].t, d }); if (d > 0) upM += d; else downM -= d; }
      ref = v;
    }
  }
  return { upM, downM, moves };
}
// 오르막·내리막 구간: 30초 칸의 높이 변화 합이 +0.5m 이상이면 오르막, −0.5m 이하면 내리막, 그 사이는 평지. 이웃한 같은 방향은 합치고 한 칸만 튄 건 합침 (mergeWalkRun)
// 이 앱이 정한 기준이고 연구로 확인하지 않음. 구간 케이던스는 그 구간을 걷기 방식으로 다시 셈 (못 세면 null)
export function slopeSegs(data, moves, position) {
  const t0 = data[0].t, tEnd = data[data.length - 1].t, n = Math.ceil((tEnd - t0) / 30000);
  const net = new Array(n).fill(0);
  for (const m of moves) net[Math.min(n - 1, Math.max(0, Math.floor((m.t - t0) / 30000)))] += m.d;
  return mergeWalkRun(net.map(d => d >= STAIR_STEP_M ? 'up' : d <= -STAIR_STEP_M ? 'down' : 'flat')).map(r => {
    const from = t0 + r.from * 30000, to = Math.min(tEnd + 1, from + r.n * 30000), res = analyzeWalk(data.filter(p => p.t >= from && p.t < to), { position, activity: 'walk' }), own = moves.filter(m => m.t >= from && m.t < to);
    return { type: r.type, durS: Math.round((Math.min(to, tEnd) - from) / 1000), upM: +own.reduce((s, m) => s + Math.max(0, m.d), 0).toFixed(1), downM: +own.reduce((s, m) => s - Math.min(0, m.d), 0).toFixed(1), cadence: res.error ? null : +res.cadence.toFixed(1), steps: res.error ? null : res.steps };
  });
}
