const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')

function loadTs(file, mocks = {}, globals = {}) {
  const module = { exports: {} }
  const fullPath = path.join(__dirname, '..', file)
  const code = ts.transpileModule(fs.readFileSync(fullPath, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText
  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    console,
    require(name) {
      if (Object.hasOwn(mocks, name)) return mocks[name]
      throw new Error('Unmocked: ' + name)
    },
    ...globals,
  })
  return module.exports
}

const annual = loadTs('src/common/utils/annualReport.ts')

const makeYearReport = () => ({
  period: '2026',
  seconds: 9600,
  plays: 32,
  completed: 28,
  skipped: 2,
  activeDays: 12,
  uniqueTracks: 6,
  streak: 5,
  archived: false,
  partial: false,
  limited: false,
  firstAt: new Date(2026, 2, 10).getTime(),
  hours: Array.from({ length: 24 }, (_, h) => (h === 1 ? 2400 : h === 21 ? 3600 : h === 14 ? 1800 : h === 9 ? 1800 : 0)),
  days: [
    { date: '2026-03-10', seconds: 1800 },
    { date: '2026-06-18', seconds: 1800 },
    { date: '2026-10-05', seconds: 3600 },
    { date: '2026-10-06', seconds: 2400 },
  ],
  tracks: [
    { track: { id: 'tx_1', source: 'tx', name: '夜空星河', singer: '周杰伦' }, seconds: 3600, plays: 12, completed: 11, skipped: 0 },
    { track: { id: 'wy_2', source: 'wy', name: '星河入梦 (Live)', singer: '陈奕迅 / 林俊杰' }, seconds: 2400, plays: 9, completed: 8, skipped: 1 },
    { track: { id: 'bili_3', source: 'bili', name: '秋日私语 Remix', singer: '久石让' }, seconds: 1800, plays: 6, completed: 5, skipped: 0 },
    { track: { id: 'tx_4', source: 'tx', name: '春日微风', singer: '周杰伦' }, seconds: 1800, plays: 5, completed: 4, skipped: 1 },
  ],
  artists: [
    { name: '周杰伦', seconds: 5400, plays: 17, completed: 15, skipped: 1 },
    { name: '陈奕迅', seconds: 2400, plays: 9, completed: 8, skipped: 1 },
    { name: '久石让', seconds: 1800, plays: 6, completed: 5, skipped: 0 },
  ],
  sources: [
    { source: 'tx', seconds: 5400, plays: 17 },
    { source: 'wy', seconds: 2400, plays: 9 },
    { source: 'bili', seconds: 1800, plays: 6 },
  ],
})

const makeMonthlyReports = () => ({
  3: {
    period: '2026-03',
    seconds: 1800,
    activeDays: 1,
    days: [{ date: '2026-03-10', seconds: 1800 }],
    tracks: [{ track: { id: 'tx_4', source: 'tx', name: '春日微风', singer: '周杰伦' }, seconds: 1800, plays: 5 }],
    artists: [{ name: '周杰伦', seconds: 1800, plays: 5 }],
  },
  6: {
    period: '2026-06',
    seconds: 1800,
    activeDays: 1,
    days: [{ date: '2026-06-18', seconds: 1800 }],
    tracks: [{ track: { id: 'wy_2', source: 'wy', name: '星河入梦 (Live)', singer: '陈奕迅 / 林俊杰' }, seconds: 1800, plays: 6 }],
    artists: [{ name: '陈奕迅', seconds: 1800, plays: 6 }],
  },
  10: {
    period: '2026-10',
    seconds: 6000,
    activeDays: 2,
    days: [{ date: '2026-10-05', seconds: 3600 }, { date: '2026-10-06', seconds: 2400 }],
    tracks: [{ track: { id: 'tx_1', source: 'tx', name: '夜空星河', singer: '周杰伦' }, seconds: 3600, plays: 12 }],
    artists: [{ name: '周杰伦', seconds: 3600, plays: 12 }],
  },
})

test('Desktop annual report engine computes full 12-slide dimensions accurately', () => {
  const report = annual.buildDesktopAnnualReport({
    year: '2026',
    yearReport: makeYearReport(),
    monthlyReports: makeMonthlyReports(),
    coverByTrackId: new Map([['tx:tx_1', 'https://cover.test/1.jpg']]),
    coverByArtist: new Map([['周杰伦', 'https://cover.test/jay.jpg']]),
    sourceNameMap: { tx: 'QQ 音乐', wy: '网易云音乐', bili: 'B 站音乐' },
  })

  assert.equal(report.year, '2026')
  assert.equal(report.hasData, true)
  assert.equal(report.totalSeconds, 9600)
  assert.equal(report.totalMinutes, 160)
  assert.equal(report.totalHoursText, '2.7')
  assert.equal(report.activeDays, 12)
  assert.equal(report.longestStreak, 5)
  assert.equal(report.peakMonth, 10)
  assert.equal(report.emptyMonths, 9)
  assert.equal(report.dominantSeason.key, 'autumn')
  assert.equal(report.dominantSeason.topTrackName, '夜空星河')
  assert.equal(report.peakHour, 21)
  assert.ok(report.lateNightHighlight && report.lateNightHighlight.hasLateNight)
  assert.equal(report.lateNightHighlight.hour, 1)

  // Cover direct match + artist fallback + firstDate from monthly reports
  assert.equal(report.topTracks[0].cover, 'https://cover.test/1.jpg')
  assert.equal(report.topTracks[0].firstDate, '2026-10-05')
  const springSong = report.topTracks.find(t => t.id === 'tx_4')
  assert.equal(springSong.cover, 'https://cover.test/jay.jpg')
  assert.equal(springSong.firstDate, '2026-03-10')

  // Heatmap & keywords & sources & personality & achievements
  assert.equal(report.heatmapByMonth.length, 12)
  assert.equal(report.heatmapByMonth.reduce((s, m) => s + m.length, 0), 365)
  assert.ok(report.keywords.some(k => k.word.includes('星河')))
  assert.equal(report.keywords.some(k => k.word.toLowerCase() === 'live' || k.word.toLowerCase() === 'remix'), false)
  assert.equal(report.sources.length, 3)
  assert.equal(report.sources[0].label, 'QQ 音乐')
  assert.ok(report.achievements.length >= 2 && report.achievements.length <= 4)
  assert.match(report.personality.code, /^[A-Z]{4}$/)
  assert.equal(report.personality.dimensions.length, 3)
})

test('Desktop annual report engine handles empty year safely', () => {
  const empty = annual.buildDesktopAnnualReport({
    year: '2024',
    yearReport: {
      period: '2024', seconds: 0, plays: 0, completed: 0, skipped: 0,
      activeDays: 0, uniqueTracks: 0, streak: 0, archived: true, partial: false, limited: false,
      hours: [], days: [], tracks: [], artists: [], sources: [],
    },
    monthlyReports: {},
  })
  assert.equal(empty.hasData, false)
  assert.equal(empty.totalMinutes, 0)
  assert.equal(empty.lateNightHighlight, null)
  assert.equal(empty.months.length, 12)
  assert.equal(empty.seasons.length, 4)
  assert.ok(empty.achievements.length >= 1)
  assert.match(empty.personality.code, /^[A-Z]{4}$/)
})

test('Desktop annual report modal, canvas share card, and dual entries satisfy wiring contracts', () => {
  const read = rel => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8')
  const modalVue = read('src/renderer/views/Listening/AnnualReportModal.vue')
  const shareImg = read('src/renderer/views/Listening/annualShareImage.ts')
  const listeningVue = read('src/renderer/views/Listening/index.vue')
  const recVue = read('src/renderer/views/Recommendations/index.vue')

  for (const slideId of [
    "'cover'", "'time'", "'calendar'", "'seasons'", "'rhythm'",
    "'artist_hero'", "'artists_top'", "'song_hero'", "'top_tracks'",
    "'journey'", "'achievements'", "'finale'",
  ]) {
    assert.ok(modalVue.includes(`id: ${slideId}`), `Missing desktop slide ${slideId}`)
  }
  assert.ok(modalVue.includes('toggleBgm'), 'Desktop report should have BGM mute/play toggle')
  assert.ok(modalVue.includes('saveListeningShareImage'), 'Desktop report should support saving share PNG')
  assert.ok(modalVue.includes('copyListeningShareImage'), 'Desktop report should support copying share PNG')
  assert.equal(modalVue.includes('一键收藏为我的歌单'), false, 'Should not include unchecked save-to-playlist feature')

  assert.ok(shareImg.includes('1080') && shareImg.includes('1920'), 'Desktop share poster should be 1080x1920')
  assert.ok(listeningVue.includes('AnnualReportModal'), 'Listening page must mount AnnualReportModal')
  assert.ok(listeningVue.includes('年度听歌报告'), 'Listening page must expose prominent annual report entry')
  assert.ok(recVue.includes('AnnualReportModal'), 'Discovery/Recommendations page must mount AnnualReportModal')
  assert.ok(recVue.includes('年度听歌报告'), 'Discovery/Recommendations page must expose annual report entry')
})
