<template>
  <teleport to="body">
    <div
      v-if="visible"
      :class="[$style.overlay, $style[`theme_${currentSlide.theme}`]]"
      role="dialog"
      aria-modal="true"
      :aria-label="`${selectedYear} 年度听歌报告`"
      @wheel.prevent="handleWheel"
    >
      <!-- Ambient glowing blobs -->
      <div :class="$style.ambientA" />
      <div :class="$style.ambientB" />

      <!-- Top floating toolbar -->
      <header :class="$style.topBar">
        <div :class="$style.topLeft">
          <span :class="$style.brandTag">LX FLOW · {{ selectedYear }} 年度报告</span>
          <select
            v-if="availableYears.length > 1"
            v-model="selectedYear"
            :class="$style.yearSelect"
            aria-label="选择年份"
          >
            <option v-for="y in availableYears" :key="y" :value="y">{{ y }} 年</option>
          </select>
        </div>

        <div :class="$style.progressDots" role="tablist" aria-label="报告章节进度">
          <button
            v-for="(slide, idx) in slides"
            :key="slide.id"
            type="button"
            :class="[$style.dot, { [$style.dotActive]: idx == pageIndex, [$style.dotPassed]: idx < pageIndex }]"
            :title="slide.label"
            @click="goTo(idx)"
          />
        </div>

        <div :class="$style.topRight">
          <button
            v-if="bgmTrackName"
            type="button"
            :class="[$style.iconPill, { [$style.bgmSpinning]: bgmPlaying }]"
            :title="bgmPlaying ? '点击暂停背景音乐' : '点击播放年度歌曲 BGM'"
            @click="toggleBgm"
          >
            <span :class="$style.musicDisc">♫</span>
            <span :class="$style.bgmText">{{ bgmPlaying ? bgmTrackName : '已静音' }}</span>
          </button>
          <button type="button" :class="$style.closeBtn" aria-label="关闭年度报告" @click="closeModal">✕</button>
        </div>
      </header>

      <!-- Main Stage -->
      <div :class="$style.stageWrap">
        <!-- Left subtle prev arrow -->
        <button
          type="button"
          :class="[$style.navArrow, $style.navPrev]"
          :disabled="pageIndex <= 0"
          aria-label="上一页"
          @click="prevPage"
        >
          ‹
        </button>

        <!-- Phone-like Magazine Card Stage (9:16 editorial ratio on desktop) -->
        <div :class="$style.bookFrame">
          <div v-if="loading" :class="$style.loadingBox">
            <div :class="$style.loadingVinyl" />
            <p>正在将 {{ selectedYear }} 年的声音装订成册…</p>
          </div>

          <div v-else-if="!reportData.hasData" :class="$style.emptyBox">
            <div :class="$style.emptyBadge">{{ selectedYear }}</div>
            <h2>这一年还没有留下听歌足迹</h2>
            <p>播放任意歌曲满 30 秒，或通过 WebDAV 同步手机端听歌档案后，即可解锁你的专属动态年度报告。</p>
            <button type="button" :class="$style.primaryCta" @click="closeModal">返回听歌</button>
          </div>

          <transition v-else :name="transitionName" mode="out-in">
            <article :key="`${selectedYear}-${currentSlide.id}`" :class="[$style.slide, $style[`slide_${currentSlide.id}`]]">
              <!-- P1: COVER -->
              <template v-if="currentSlide.id == 'cover'">
                <div :class="$style.collageWall" aria-hidden="true">
                  <div :class="$style.collageTrackTop">
                    <div
                      v-for="(item, i) in coverWallItems"
                      :key="`t-${i}`"
                      :class="$style.collageTile"
                      :style="tileBg(item.cover, i)"
                    >
                      <img v-if="item.cover" :src="item.cover" alt="" loading="lazy">
                      <span v-else>{{ item.initial }}</span>
                    </div>
                  </div>
                </div>
                <div :class="$style.coverCenter">
                  <div :class="$style.coverYearBadge">{{ reportData.year }} ANNUAL MUSIC REPORT</div>
                  <h1 :class="$style.coverHeadline">将一年的声音<br>装订成册</h1>
                  <p :class="$style.coverSub">
                    这一年，音乐陪你走过 <b>{{ reportData.companionDays }}</b> 天时光（始于 {{ reportData.firstDate.replaceAll('-', '.') }}）
                  </p>
                  <div :class="$style.chapterList">
                    <div><span>[01]</span><b>TIME</b> · 时光</div>
                    <div><span>[02]</span><b>LOVE</b> · 热爱</div>
                    <div><span>[03]</span><b>JOURNEY</b> · 漫游</div>
                    <div><span>[04]</span><b>DISCOVERY</b> · 奇遇</div>
                  </div>
                  <button type="button" :class="$style.primaryCta" @click="nextPage">
                    翻开我的 {{ reportData.year }} 年 →
                  </button>
                </div>
              </template>

              <!-- P2: TIME & ROLLING MINUTES -->
              <template v-else-if="currentSlide.id == 'time'">
                <div :class="$style.vinylArc" aria-hidden="true">
                  <div
                    v-for="(v, idx) in vinylDiscs"
                    :key="idx"
                    :class="[$style.arcDisc, $style[`arcDisc${idx}`]]"
                    :style="tileBg(v.cover, idx + 2)"
                  >
                    <img v-if="v.cover" :src="v.cover" alt="">
                    <i :class="$style.discHole" />
                  </div>
                </div>
                <div :class="$style.timeCenter">
                  <p :class="$style.chapterEyebrow">CHAPTER [01] · TIME</p>
                  <p :class="$style.labelMuted">今年你的听歌分钟数</p>
                  <div :class="$style.rollingNumber">{{ animatedMinutes }}</div>
                  <div :class="$style.unitTag">约 {{ reportData.totalHoursText }} 小时</div>
                  <div :class="$style.timeFacts">
                    <p>全年听歌 <b>{{ reportData.activeDays }}</b> 天 · 最长连续 <b>{{ reportData.longestStreak }}</b> 天</p>
                    <p>共听过 <b>{{ reportData.uniqueTracks }}</b> 首歌 · 遇见 <b>{{ reportData.uniqueArtists }}</b> 位歌手</p>
                    <p :class="$style.quoteLine">{{ reportData.summaryComment }}</p>
                  </div>
                </div>
              </template>

              <!-- P3: HEATMAP & JOURNAL CALENDAR -->
              <template v-else-if="currentSlide.id == 'calendar'">
                <div :class="$style.slideHeader">
                  <p :class="$style.chapterEyebrow">{{ reportData.year }} 听歌年历 & 手账</p>
                  <h2>每一格微光，都是听歌的日子</h2>
                </div>
                <div :class="$style.heatmapGrid">
                  <div v-for="(days, mIdx) in reportData.heatmapByMonth" :key="mIdx" :class="$style.heatMonth">
                    <span :class="$style.heatMonthLabel">{{ mIdx + 1 }}月</span>
                    <div :class="$style.heatDots">
                      <i
                        v-for="cell in days"
                        :key="cell.date"
                        :class="[$style.heatDot, $style[`heatL${cell.level}`]]"
                        :title="`${cell.date} · ${Math.round(cell.seconds / 60)} 分钟`"
                      />
                    </div>
                  </div>
                </div>
                <div :class="$style.journalBox">
                  <div
                    v-for="(m, idx) in activeMonthsPreview"
                    :key="m.month"
                    :class="$style.journalRow"
                    :style="{ animationDelay: `${idx * 90}ms` }"
                  >
                    <span :class="$style.journalMonth">{{ m.month }}月</span>
                    <div :class="$style.journalTape">
                      <img v-if="m.cover" :src="m.cover" alt="">
                      <strong>{{ m.topArtist || '静享旋律' }}</strong>
                      <span>{{ m.topTrackName ? `《${m.topTrackName}》` : `${Math.max(1, Math.round(m.seconds / 60))} 分钟` }}</span>
                    </div>
                  </div>
                </div>
                <p :class="$style.footerCaption">
                  <b>{{ reportData.peakMonth }} 月</b>是你听歌最沉浸的月份
                  <template v-if="reportData.emptyMonths > 0"> · 另有 {{ reportData.emptyMonths }} 个月在认真听世界</template>
                </p>
              </template>

              <!-- P4: FOUR SEASONS & POSTAGE STAMP -->
              <template v-else-if="currentSlide.id == 'seasons'">
                <div :class="$style.slideHeader">
                  <p :class="$style.chapterEyebrow">四季听歌占比 & 声音邮票</p>
                  <h2>{{ selectedSeason.label }}日关键词：{{ selectedSeason.keyword }}</h2>
                </div>
                <div :class="$style.stampWrap">
                  <div :class="$style.postageStamp">
                    <div :class="$style.stampPhoto" :style="tileBg(selectedSeason.cover, 4)">
                      <img v-if="selectedSeason.cover" :src="selectedSeason.cover" alt="">
                      <span v-else>{{ selectedSeason.label }}</span>
                    </div>
                    <div :class="$style.stampMeta">
                      <span>#{{ selectedSeason.label }}日代表曲</span>
                      <strong>{{ selectedSeason.topTrackName ? `《${selectedSeason.topTrackName}》` : '四季留声' }}</strong>
                      <small>{{ selectedSeason.topArtist || '点击下方切换四季' }}</small>
                    </div>
                  </div>
                  <p :class="$style.seasonQuote">{{ selectedSeason.quote }}</p>
                </div>
                <div :class="$style.seasonGrid">
                  <button
                    v-for="s in reportData.seasons"
                    :key="s.key"
                    type="button"
                    :class="[$style.seasonTile, $style[`season_${s.key}`], { [$style.seasonActive]: activeSeasonKey == s.key }]"
                    @click="activeSeasonKey = s.key"
                  >
                    <span>{{ s.label }}季</span>
                    <strong>{{ s.percent }}%</strong>
                    <small>{{ s.seconds > 0 ? `${Math.max(1, Math.round(s.seconds / 60))} 分钟` : '认真生活 ING' }}</small>
                  </button>
                </div>
              </template>

              <!-- P5: 24H RHYTHM & LATE NIGHT -->
              <template v-else-if="currentSlide.id == 'rhythm'">
                <div :class="$style.slideHeaderLight">
                  <p :class="$style.chapterEyebrowLight">24H 听歌节律 · 昼夜星轨</p>
                  <h2>你最爱在<span>{{ reportData.peakPeriodName }}</span>听歌</h2>
                  <p :class="$style.subLight">{{ reportData.peakHourRange }} 是你全年最活跃的黄金时段</p>
                </div>
                <div :class="$style.rhythmChart">
                  <div v-for="(sec, h) in reportData.hours" :key="h" :class="$style.hourCol" :title="`${String(h).padStart(2, '0')}:00 · ${Math.round(sec / 60)} 分钟`">
                    <div :class="$style.hourStemWrap">
                      <span
                        :class="[$style.hourStem, { [$style.hourPeak]: h == reportData.peakHour }]"
                        :style="{ height: `${hourBarPct(sec)}%`, animationDelay: `${h * 25}ms` }"
                      >
                        <i :class="$style.hourDiamond" />
                      </span>
                    </div>
                    <small v-if="h % 6 == 0">{{ String(h).padStart(2, '0') }}</small>
                  </div>
                </div>
                <div v-if="reportData.lateNightHighlight" :class="$style.nightCard">
                  <div :class="$style.nightCover" :style="tileBg(nightCard.cover, 7)">
                    <img v-if="nightCard.cover" :src="nightCard.cover" alt="">
                    <span v-else>☾</span>
                  </div>
                  <div :class="$style.nightBody">
                    <span :class="$style.nightTag">
                      {{ nightCard.hasLateNight ? '深夜陪伴时刻' : '最沉浸的一天' }}
                    </span>
                    <strong>
                      {{ nightCard.dateLabel }} · {{ nightCard.hourLabel }}
                    </strong>
                    <p>
                      耳机里响着 <b>《{{ nightCard.trackName || '心头好歌' }}》</b>
                      <template v-if="nightCard.singer"> - {{ nightCard.singer }}</template>
                    </p>
                  </div>
                </div>
                <p :class="$style.footerLight">{{ reportData.peakPeriodQuote }}</p>
              </template>

              <!-- P6: CHAPTER 02 LOVE + ANNUAL ARTIST REVEAL -->
              <template v-else-if="currentSlide.id == 'artist_hero'">
                <div :class="$style.loveHeroWrap">
                  <div :class="$style.loveBadge">
                    <svg viewBox="0 0 80 80" width="54" height="54" aria-hidden="true">
                      <defs>
                        <linearGradient id="goldHeart" x1="0" y1="0" x2="1" y2="1">
                          <stop offset="0%" stop-color="#F7DFA4" />
                          <stop offset="50%" stop-color="#C89B54" />
                          <stop offset="100%" stop-color="#F4D798" />
                        </linearGradient>
                      </defs>
                      <path
                        d="M40 68 C22 54 10 42 10 27 C10 17 18 10 27 10 C33 10 38 14 40 19 C42 14 47 10 53 10 C62 10 70 17 70 27 C70 42 58 54 40 68 Z"
                        fill="none"
                        stroke="url(#goldHeart)"
                        stroke-width="4.5"
                      />
                    </svg>
                    <span>CHAPTER [02] · LOVE</span>
                  </div>
                  <p :class="$style.labelMuted">{{ reportData.year }} 年度歌手</p>
                  <div :class="$style.artistSpotlight">
                    <div :class="$style.artistHalo" />
                    <div :class="$style.artistAvatarBig" :style="tileBg(topArtist?.cover, 1)">
                      <img v-if="topArtist?.cover" :src="topArtist.cover" alt="">
                      <span v-else>{{ (topArtist?.name || '乐').slice(0, 1) }}</span>
                    </div>
                  </div>
                  <h2 :class="$style.artistLaurel">
                    <i>❦</i> {{ topArtist?.name || '暂无记录' }} <i>❦</i>
                  </h2>
                  <p :class="$style.quoteLine">你耳朵里的绝对主角，非 TA 莫属</p>
                  <div v-if="topArtist" :class="$style.statChips">
                    <span>陪伴 <b>{{ Math.max(1, Math.round((topArtist?.seconds ?? 0) / 60)) }}</b> 分钟</span>
                    <span>播放 <b>{{ topArtist?.plays ?? 0 }}</b> 次</span>
                    <span>收听 <b>{{ topArtist?.trackCount ?? 0 }}</b> 首作品</span>
                  </div>
                </div>
              </template>

              <!-- P7: TOP 5 ARTISTS PENDANT NECKLACE -->
              <template v-else-if="currentSlide.id == 'artists_top'">
                <div :class="$style.slideHeader">
                  <p :class="$style.chapterEyebrow">你的年度歌手榜</p>
                  <h2>声音挚友 TOP {{ Math.min(5, reportData.topArtists.length) }}</h2>
                </div>
                <div :class="$style.pendantStage">
                  <svg :class="$style.chainSvg" viewBox="0 0 360 66" preserveAspectRatio="none" aria-hidden="true">
                    <path d="M 10 4 Q 180 68 350 4" fill="none" stroke="#DF9F8E" stroke-width="2.5" stroke-dasharray="5 3" />
                  </svg>
                  <div :class="$style.pendantRow">
                    <div
                      v-for="entry in pendantArtists"
                      :key="entry.artist.name"
                      :class="[$style.pendantItem, { [$style.pendantFirst]: entry.rankIdx == 0 }]"
                      :style="{ animationDelay: `${entry.rankIdx * 140}ms` }"
                    >
                      <span :class="$style.pendantRank">TOP{{ entry.rankIdx + 1 }}</span>
                      <div :class="$style.pendantFrame" :style="tileBg(entry.artist.cover, entry.rankIdx)">
                        <img v-if="entry.artist.cover" :src="entry.artist.cover" alt="">
                        <span v-else>{{ entry.artist.name.slice(0, 1) }}</span>
                      </div>
                    </div>
                  </div>
                </div>
                <ol :class="$style.artistList">
                  <li v-for="(artist, idx) in reportData.topArtists.slice(0, 5)" :key="artist.name">
                    <span :class="$style.listIdx">{{ String(idx + 1).padStart(2, '0') }}.</span>
                    <strong>{{ artist.name }}</strong>
                    <small>{{ Math.max(1, Math.round(artist.seconds / 60)) }} 分钟 · {{ artist.trackCount }} 首</small>
                  </li>
                </ol>
              </template>

              <!-- P8: ANNUAL SONG 3D TILTED VINYL -->
              <template v-else-if="currentSlide.id == 'song_hero'">
                <div :class="$style.slideHeader">
                  <p :class="$style.chapterEyebrow">{{ reportData.year }} 年度歌曲</p>
                  <h2>单曲循环的心动频率</h2>
                </div>
                <div :class="$style.tiltedDiscScene">
                  <div :class="[$style.tiltedDisc, { [$style.discSpinActive]: bgmPlaying }]" :style="tileBg(topTrack?.cover, 3)">
                    <img v-if="topTrack?.cover" :src="topTrack.cover" alt="">
                    <span v-else :class="$style.discInitial">{{ (topTrack?.name || '♫').slice(0, 1) }}</span>
                    <div :class="$style.discCenterRing" />
                  </div>
                </div>
                <div v-if="topTrack" :class="$style.songHeroInfo">
                  <h3>《{{ topTrack?.name ?? '' }}》</h3>
                  <p :class="$style.songSinger">{{ topTrack?.singer ?? '' }}</p>
                  <div :class="$style.songStatsBox">
                    <div><span>今年共播放</span><strong>{{ topTrack?.plays ?? 0 }} 遍</strong></div>
                    <div><span>累计收听</span><strong>{{ Math.max(1, Math.round((topTrack?.seconds ?? 0) / 60)) }} 分钟</strong></div>
                    <div><span>首次相遇</span><strong>{{ (topTrack?.firstDate ?? '').replaceAll('-', '.') }}</strong></div>
                  </div>
                  <button type="button" :class="$style.playNowBtn" @click="playReportTrack(topTrack)">
                    ▶ 播放这首年度单曲
                  </button>
                </div>
              </template>

              <!-- P9: ANNUAL TOP 10 PLAYLIST -->
              <template v-else-if="currentSlide.id == 'top_tracks'">
                <div :class="$style.slideHeader">
                  <p :class="$style.chapterEyebrow">{{ reportData.year }} 年度歌单</p>
                  <h2>最常回放的 TOP {{ Math.min(10, reportData.topTracks.length) }}</h2>
                </div>
                <div :class="$style.top10Layout">
                  <ol :class="$style.top10List">
                    <li
                      v-for="(item, idx) in reportData.topTracks.slice(0, 10)"
                      :key="item.key"
                      :class="$style.top10Row"
                      @click="playReportTrack(item)"
                    >
                      <span :class="$style.top10Idx">{{ String(idx + 1).padStart(2, '0') }}.</span>
                      <div :class="$style.top10Meta">
                        <strong>{{ item.name }}</strong>
                        <small>{{ item.singer }}</small>
                      </div>
                      <span :class="$style.top10Count">{{ item.plays }}遍</span>
                    </li>
                  </ol>
                  <div :class="$style.sideDiscs" aria-hidden="true">
                    <div
                      v-for="(item, idx) in reportData.topTracks.slice(0, 4)"
                      :key="item.key"
                      :class="$style.sideDisc"
                      :style="{ ...tileBg(item.cover, idx + 1), animationDelay: `${idx * 160}ms` }"
                    >
                      <img v-if="item.cover" :src="item.cover" alt="">
                      <span v-else>{{ item.name.slice(0, 1) }}</span>
                    </div>
                  </div>
                </div>
              </template>

              <!-- P10: CHAPTER 03 JOURNEY - KEYWORDS LAMP & MARQUEE ROAM -->
              <template v-else-if="currentSlide.id == 'journey'">
                <div :class="$style.lampBeam" aria-hidden="true" />
                <div :class="$style.slideHeaderLight">
                  <p :class="$style.chapterEyebrowLight">CHAPTER [03] · JOURNEY</p>
                  <h2>年度词典 & 音乐漫游</h2>
                </div>
                <div :class="$style.keywordCloud">
                  <div
                    v-for="(kw, idx) in reportData.keywords.slice(0, 8)"
                    :key="kw.word"
                    :class="[$style.kwItem, idx == 0 ? $style.kwPrimary : '']"
                    :style="{ animationDelay: `${idx * 80}ms` }"
                  >
                    <strong>{{ kw.word }}</strong>
                    <span>{{ kw.count }}次</span>
                  </div>
                </div>
                <div :class="$style.marqueeBox" aria-hidden="true">
                  <div v-for="(row, rIdx) in marqueeRows" :key="rIdx" :class="[$style.marqueeRow, rIdx % 2 == 1 ? $style.marqueeReverse : '']">
                    <span
                      v-for="(title, tIdx) in row"
                      :key="`${rIdx}-${tIdx}`"
                      :class="{ [$style.marqueeLit]: isMarqueeHighlighted(title) }"
                    >
                      {{ title }}
                    </span>
                  </div>
                </div>
                <div :class="$style.sourcePills">
                  <button
                    type="button"
                    :class="[$style.sourceChip, { [$style.sourceChipActive]: activeSourceFilter == 'all' }]"
                    @click="activeSourceFilter = 'all'"
                  >
                    全部音源
                  </button>
                  <button
                    v-for="src in reportData.sources"
                    :key="src.source"
                    type="button"
                    :class="[$style.sourceChip, { [$style.sourceChipActive]: activeSourceFilter == src.source }]"
                    @click="activeSourceFilter = src.source"
                  >
                    {{ src.label }} · {{ src.percent }}%
                  </button>
                </div>
              </template>

              <!-- P11: CHAPTER 04 DISCOVERY - ACHIEVEMENTS -->
              <template v-else-if="currentSlide.id == 'achievements'">
                <div :class="$style.slideHeader">
                  <p :class="$style.chapterEyebrow">CHAPTER [04] · DISCOVERY</p>
                  <h2>解锁 {{ reportData.achievements.length }} 枚年度成就</h2>
                </div>
                <div :class="$style.achievementGrid">
                  <div
                    v-for="(ach, idx) in reportData.achievements"
                    :key="ach.id"
                    :class="$style.sealCard"
                    :style="{ animationDelay: `${idx * 120}ms` }"
                  >
                    <div :class="$style.waxSeal" :style="{ background: `radial-gradient(circle at 32% 30%, #FFF1BE, ${ach.accent})` }">
                      <span>★</span>
                      <small>{{ reportData.year }}</small>
                    </div>
                    <div :class="$style.sealBody">
                      <strong>{{ ach.title }}</strong>
                      <p>{{ ach.subtitle }}</p>
                      <em>{{ ach.metric }}</em>
                    </div>
                  </div>
                </div>
                <div :class="$style.ageBanner">
                  <div :class="$style.ageNum">{{ reportData.personality.musicAge }}<span>岁</span></div>
                  <div>
                    <strong>你的年度音乐年龄</strong>
                    <p>{{ reportData.personality.musicAgeTag }}</p>
                  </div>
                </div>
              </template>

              <!-- P12: FINALE - PERSONALITY SUMMARY CARD & EXPORT -->
              <template v-else-if="currentSlide.id == 'finale'">
                <div :class="$style.finaleHead">
                  <span>你的 {{ reportData.year }} 年度音乐人格</span>
                  <label :class="$style.privacyToggle">
                    <input v-model="includeNames" type="checkbox"> 显示歌名歌手
                  </label>
                </div>
                <div :class="$style.personalityCard">
                  <div :class="$style.pCardTop">
                    <h2>{{ reportData.personality.code }}-{{ reportData.personality.title }}</h2>
                    <span :class="$style.pSoulPill">{{ reportData.personality.soulColorName }}</span>
                  </div>
                  <p :class="$style.pTagline">{{ reportData.personality.tagline }}</p>
                  <div :class="$style.pDims">
                    <span v-for="d in reportData.personality.dimensions" :key="d.label">
                      <b>{{ d.percent }}%</b> {{ d.label }}
                    </span>
                  </div>
                  <div :class="$style.pMiddle">
                    <div :class="$style.pGrid">
                      <div><small>音乐年龄</small><strong>{{ reportData.personality.musicAge }} 岁</strong></div>
                      <div><small>听歌时长</small><strong>{{ reportData.totalMinutes }} 分钟</strong></div>
                      <div><small>听歌首数</small><strong>{{ reportData.uniqueTracks }} 首</strong></div>
                      <div><small>活跃天数</small><strong>{{ reportData.activeDays }} 天</strong></div>
                    </div>
                    <div :class="$style.pMiniVinyl" :style="tileBg(topTrack?.cover, 5)">
                      <img v-if="topTrack?.cover" :src="topTrack.cover" alt="">
                      <i />
                    </div>
                  </div>
                  <div :class="$style.pHighlight">
                    <div>
                      <small>年度歌曲</small>
                      <strong>{{ includeNames && topTrack ? topTrack?.name : `${reportData.totalHoursText} 小时热忱` }}</strong>
                    </div>
                    <div>
                      <small>年度歌手</small>
                      <strong>{{ includeNames && topArtist ? topArtist?.name : `${reportData.uniqueArtists} 位挚友` }}</strong>
                    </div>
                  </div>
                  <div :class="$style.pFooter">
                    <span>活跃时段：{{ reportData.peakPeriodName }}（{{ reportData.peakHourRange }}）</span>
                    <em>{{ reportData.personality.activePeriodEn }}</em>
                  </div>
                </div>
                <div :class="$style.finaleActions">
                  <button type="button" :class="$style.primaryCta" :disabled="exporting" @click="savePoster">
                    {{ exporting ? '正在保存…' : '保存分享海报' }}
                  </button>
                  <button type="button" :class="$style.secondaryCta" :disabled="exporting" @click="copyPoster">
                    复制图片
                  </button>
                  <button type="button" :class="$style.secondaryCta" @click="goTo(0)">
                    再看一遍
                  </button>
                </div>
                <p v-if="exportTip" :class="$style.exportTip" role="status">{{ exportTip }}</p>
              </template>
            </article>
          </transition>

          <!-- Bottom page cue -->
          <div v-if="reportData.hasData && pageIndex < slides.length - 1" :class="$style.swipeCue" @click="nextPage">
            <span>{{ pageIndex + 1 }} / {{ slides.length }} · 下滑或点击下一页</span>
            <i>⌄</i>
          </div>
        </div>

        <!-- Right next arrow -->
        <button
          type="button"
          :class="[$style.navArrow, $style.navNext]"
          :disabled="pageIndex >= slides.length - 1"
          aria-label="下一页"
          @click="nextPage"
        >
          ›
        </button>
      </div>
    </div>
  </teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from '@common/utils/vueTools'
import { LIST_IDS } from '@common/constants'
import { listeningDate } from '@common/types/listening'
import type { ListeningReport } from '@common/types/listening'
import {
  buildDesktopAnnualReport,
  type AnnualReportData,
  type AnnualTrackItem,
  type SeasonKey,
} from '@common/utils/annualReport'
import { sourceNames } from '@renderer/store'
import { userLists } from '@renderer/store/list/state'
import { getListMusics } from '@renderer/store/list/listManage'
import { setTempList } from '@renderer/store/list/action'
import { isPlay, playMusicInfo } from '@renderer/store/player/state'
import { pause, play, playList } from '@renderer/core/player/action'
import { getListeningOverview, getListeningReport } from '@renderer/utils/recommendation/listeningIpc'
import { renderAnnualPersonalityPoster } from './annualShareImage'
import { copyListeningShareImage, saveListeningShareImage } from './shareExport'

const props = defineProps<{
  visible: boolean
  initialYear?: string
}>()
const emit = defineEmits<(event: 'close') => void>()

type SlideId =
  | 'cover'
  | 'time'
  | 'calendar'
  | 'seasons'
  | 'rhythm'
  | 'artist_hero'
  | 'artists_top'
  | 'song_hero'
  | 'top_tracks'
  | 'journey'
  | 'achievements'
  | 'finale'

interface SlideMeta {
  id: SlideId
  label: string
  theme: 'pastel' | 'lavender' | 'warm' | 'night' | 'rose' | 'sunset'
}

const slides: SlideMeta[] = [
  { id: 'cover', label: '封面', theme: 'pastel' },
  { id: 'time', label: '时光', theme: 'lavender' },
  { id: 'calendar', label: '年历', theme: 'rose' },
  { id: 'seasons', label: '四季', theme: 'warm' },
  { id: 'rhythm', label: '节律', theme: 'night' },
  { id: 'artist_hero', label: '年度歌手', theme: 'rose' },
  { id: 'artists_top', label: '歌手榜', theme: 'pastel' },
  { id: 'song_hero', label: '年度歌曲', theme: 'lavender' },
  { id: 'top_tracks', label: '年度歌单', theme: 'pastel' },
  { id: 'journey', label: '词典漫游', theme: 'night' },
  { id: 'achievements', label: '年度成就', theme: 'lavender' },
  { id: 'finale', label: '音乐人格', theme: 'sunset' },
]

const TILE_PALETTES = [
  'linear-gradient(135deg, #F6B8D0, #9D8DF1)',
  'linear-gradient(135deg, #9AD5F5, #8494FF)',
  'linear-gradient(135deg, #FFD4A3, #F5897C)',
  'linear-gradient(135deg, #B5E6C8, #63B3ED)',
  'linear-gradient(135deg, #D9B8FF, #F48FB1)',
  'linear-gradient(135deg, #FBD38D, #B794F4)',
  'linear-gradient(135deg, #81E6D9, #667EEA)',
  'linear-gradient(135deg, #FEB2B2, #805AD5)',
]

const createEmptyAnnualReport = (year: string): AnnualReportData => buildDesktopAnnualReport({
  year,
  yearReport: {
    period: year,
    seconds: 0,
    plays: 0,
    completed: 0,
    skipped: 0,
    activeDays: 0,
    uniqueTracks: 0,
    streak: 0,
    archived: false,
    partial: false,
    limited: false,
    generatedAt: 0,
    firstAt: 0,
    lastAt: 0,
    hours: [],
    days: [],
    tracks: [],
    artists: [],
    sources: [],
  },
  monthlyReports: {},
})

const currentYearStr = listeningDate(Date.now()).slice(0, 4)
const availableYears = ref<string[]>([currentYearStr])
const selectedYear = ref<string>(props.initialYear ?? currentYearStr)
const loading = ref(false)
const reportData = shallowRef<AnnualReportData>(createEmptyAnnualReport(selectedYear.value))
const musicByKey = shallowRef<Map<string, LX.Music.MusicInfo>>(new Map())

const pageIndex = ref(0)
const transitionName = ref('slide-up')
const animatedMinutes = ref(0)
const activeSeasonKey = ref<SeasonKey>('autumn')
const activeSourceFilter = ref<string>('all')
const includeNames = ref(true)
const exporting = ref(false)
const exportTip = ref('')
const bgmTrackName = ref('')
const bgmStartedByModal = ref(false)
let lastWheelAt = 0
let rafId = 0
let loadSeq = 0

const currentSlide = computed(() => slides[pageIndex.value] ?? slides[0])
const topTrack = computed(() => reportData.value.topTracks[0] ?? null)
const topArtist = computed(() => reportData.value.topArtists[0] ?? null)
const nightCard = computed(() => reportData.value.lateNightHighlight ?? {
  hasLateNight: false,
  hour: 21,
  hourLabel: '21:00',
  seconds: 0,
  trackName: '',
  singer: '',
  cover: '',
  dateLabel: '',
})
const pendantArtists = computed(() =>
  [3, 1, 0, 2, 4]
    .map(rankIdx => ({ rankIdx, artist: reportData.value.topArtists[rankIdx] }))
    .filter((entry): entry is { rankIdx: number, artist: NonNullable<typeof entry.artist> } => Boolean(entry.artist)),
)
const bgmPlaying = computed(() => isPlay.value && Boolean(playMusicInfo.musicInfo))

const selectedSeason = computed(() => {
  const seasons = reportData.value.seasons
  return seasons.find(s => s.key == activeSeasonKey.value) ?? reportData.value.dominantSeason
})

const coverWallItems = computed(() => {
  const tracks = reportData.value.topTracks
  const items = tracks.slice(0, 10).map(t => ({ cover: t.cover, initial: t.name.slice(0, 1) || '♫' }))
  while (items.length < 10) items.push({ cover: '', initial: ['♫', '♪', '✦', '◉'][items.length % 4] })
  return [...items, ...items]
})

const vinylDiscs = computed(() => {
  const tracks = reportData.value.topTracks
  return Array.from({ length: 5 }, (_, idx) => ({
    cover: tracks[idx]?.cover || '',
  }))
})

const activeMonthsPreview = computed(() => {
  const list = reportData.value.months.filter(m => m.seconds > 0)
  return list.slice(0, 6)
})

const marqueeRows = computed(() => {
  const tracks = reportData.value.topTracks
  const names = tracks.map(t => t.name).filter(Boolean)
  const base = names.length ? names : ['旋律漫游', '时光留声', '耳机里的星河', '年度挚爱']
  const buildRow = (shift: number) => {
    const out: string[] = []
    for (let i = 0; i < 8; i++) out.push(base[(i + shift) % base.length])
    return out
  }
  return [buildRow(0), buildRow(2), buildRow(4)]
})

const isMarqueeHighlighted = (title: string): boolean => {
  if (activeSourceFilter.value == 'all') {
    return title == reportData.value.topTracks[0]?.name || title == reportData.value.topTracks[1]?.name
  }
  return reportData.value.topTracks.some(t => t.source == activeSourceFilter.value && t.name == title)
}

const tileBg = (cover: string | undefined, idx: number) =>
  cover ? {} : { background: TILE_PALETTES[Math.abs(idx) % TILE_PALETTES.length] }

const hourBarPct = (sec: number): number => {
  const max = Math.max(1, ...reportData.value.hours)
  return sec > 0 ? Math.max(10, Math.round((sec / max) * 100)) : 4
}

const runMinuteCounter = (target: number) => {
  if (rafId) cancelAnimationFrame(rafId)
  const start = performance.now()
  const duration = 950
  const tick = (now: number) => {
    const progress = Math.min(1, (now - start) / duration)
    const eased = 1 - Math.pow(1 - progress, 3)
    animatedMinutes.value = Math.round(target * eased)
    if (progress < 1) rafId = requestAnimationFrame(tick)
  }
  rafId = requestAnimationFrame(tick)
}

const collectLibraryCoversAndTracks = async() => {
  const coverByTrackId = new Map<string, string>()
  const coverByArtist = new Map<string, string>()
  const tracksMap = new Map<string, LX.Music.MusicInfo>()
  const listIds = [LIST_IDS.DEFAULT, LIST_IDS.LOVE, ...userLists.map(u => u.id)]
  const lists = await Promise.all(listIds.map(async id => getListMusics(id).catch(() => [])))
  for (const list of lists) {
    for (const item of list) {
      if (!item?.id) continue
      const key = `${item.source}:${item.id}`
      if (!tracksMap.has(key)) tracksMap.set(key, item)
      if (!tracksMap.has(item.id)) tracksMap.set(item.id, item)
      const pic = item.meta?.picUrl ?? ''
      if (pic) {
        if (!coverByTrackId.has(key)) coverByTrackId.set(key, pic)
        if (!coverByTrackId.has(item.id)) coverByTrackId.set(item.id, pic)
        const firstArtist = String(item.singer || '').split(/[、,，/&]+/)[0]?.trim().toLowerCase()
        if (firstArtist && !coverByArtist.has(firstArtist)) coverByArtist.set(firstArtist, pic)
      }
    }
  }
  return { coverByTrackId, coverByArtist, tracksMap }
}

const startAnnualBgm = async(data: AnnualReportData, tracksMap: Map<string, LX.Music.MusicInfo>) => {
  const playable: LX.Music.MusicInfo[] = []
  for (const t of data.topTracks) {
    const hit = tracksMap.get(t.key) ?? tracksMap.get(t.id)
    if (hit) playable.push(hit)
  }
  if (!playable.length) {
    bgmTrackName.value = ''
    return
  }
  bgmTrackName.value = playable[0].name
  if (isPlay.value && playMusicInfo.musicInfo?.id == playable[0].id) return
  try {
    await setTempList(`annual_report_${data.year}`, playable)
    playList(LIST_IDS.TEMP, 0)
    bgmStartedByModal.value = true
  } catch {
    // Ignore BGM autoplay errors cleanly
  }
}

const playReportTrack = async(track: AnnualTrackItem | null) => {
  if (!track) return
  const hit = musicByKey.value.get(track.key) ?? musicByKey.value.get(track.id)
  if (!hit) return
  bgmTrackName.value = hit.name
  try {
    await setTempList(`annual_report_${selectedYear.value}`, [hit])
    playList(LIST_IDS.TEMP, 0)
    bgmStartedByModal.value = true
  } catch {}
}

const toggleBgm = () => {
  if (isPlay.value) {
    pause()
  } else if (playMusicInfo.musicInfo) {
    play()
  } else if (reportData.value.hasData) {
    void startAnnualBgm(reportData.value, musicByKey.value)
  }
}

const loadAnnualYear = async(year: string) => {
  const seq = ++loadSeq
  loading.value = true
  exportTip.value = ''
  try {
    const [overview, yearReport, library] = await Promise.all([
      getListeningOverview(),
      getListeningReport(year),
      collectLibraryCoversAndTracks(),
    ])
    if (seq != loadSeq) return

    const years = [...new Set([
      currentYearStr,
      ...overview.periods.filter(p => p.length == 4),
    ])].sort((a, b) => b.localeCompare(a))
    availableYears.value = years

    const monthsToLoad = overview.periods
      .filter(p => p.length == 7 && p.startsWith(`${year}-`))
      .map(p => Number(p.slice(5)))
      .filter(m => m >= 1 && m <= 12)

    const monthlyEntries = await Promise.all(
      monthsToLoad.map(async m => {
        const periodKey = `${year}-${String(m).padStart(2, '0')}`
        const mr = await getListeningReport(periodKey).catch(() => null)
        return [m, mr] as const
      }),
    )
    if (seq != loadSeq) return

    const monthlyReports: Record<number, ListeningReport> = {}
    for (const [m, mr] of monthlyEntries) {
      if (mr) monthlyReports[m] = mr
    }

    const built = buildDesktopAnnualReport({
      year,
      yearReport,
      monthlyReports,
      coverByTrackId: library.coverByTrackId,
      coverByArtist: library.coverByArtist,
      sourceNameMap: sourceNames.value as Record<string, string>,
    })

    musicByKey.value = library.tracksMap
    reportData.value = built
    activeSeasonKey.value = built.dominantSeason.key
    activeSourceFilter.value = 'all'
    pageIndex.value = 0

    if (built.hasData) {
      void startAnnualBgm(built, library.tracksMap)
    }
  } finally {
    if (seq == loadSeq) loading.value = false
  }
}

const goTo = (nextIdx: number) => {
  const clamped = Math.max(0, Math.min(slides.length - 1, nextIdx))
  if (clamped == pageIndex.value) return
  transitionName.value = clamped > pageIndex.value ? 'slide-up' : 'slide-down'
  pageIndex.value = clamped
}
const nextPage = () => { goTo(pageIndex.value + 1) }
const prevPage = () => { goTo(pageIndex.value - 1) }

const handleWheel = (e: Event) => {
  const we = e as WheelEvent
  const now = Date.now()
  if (now - lastWheelAt < 420) return
  if (Math.abs(we.deltaY) < 18) return
  lastWheelAt = now
  if (we.deltaY > 0) nextPage()
  else prevPage()
}

const handleKeydown = (e: KeyboardEvent) => {
  if (!props.visible) return
  if (e.key == 'Escape') {
    e.preventDefault()
    closeModal()
  } else if (e.key == 'ArrowDown' || e.key == 'ArrowRight' || e.key == 'PageDown' || e.key == ' ') {
    e.preventDefault()
    nextPage()
  } else if (e.key == 'ArrowUp' || e.key == 'ArrowLeft' || e.key == 'PageUp') {
    e.preventDefault()
    prevPage()
  }
}

const closeModal = () => {
  if (bgmStartedByModal.value && isPlay.value) {
    pause()
  }
  bgmStartedByModal.value = false
  emit('close')
}

const savePoster = async() => {
  if (!reportData.value.hasData || exporting.value) return
  exporting.value = true
  exportTip.value = ''
  try {
    const dataUrl = renderAnnualPersonalityPoster(reportData.value, includeNames.value)
    const saved = await saveListeningShareImage(dataUrl, `${reportData.value.year}-annual`, `保存 ${reportData.value.year} 年度音乐人格海报`)
    if (saved) exportTip.value = '高清年度人格海报已保存！'
  } catch {
    exportTip.value = '保存海报失败，请稍后重试'
  } finally {
    exporting.value = false
  }
}

const copyPoster = () => {
  if (!reportData.value.hasData || exporting.value) return
  exportTip.value = ''
  try {
    const dataUrl = renderAnnualPersonalityPoster(reportData.value, includeNames.value)
    copyListeningShareImage(dataUrl)
    exportTip.value = '已复制到剪贴板，可直接粘贴分享！'
  } catch {
    exportTip.value = '复制图片失败，请尝试保存文件'
  }
}

watch(() => props.visible, (open) => {
  if (open) {
    if (props.initialYear) selectedYear.value = props.initialYear
    window.addEventListener('keydown', handleKeydown)
    void loadAnnualYear(selectedYear.value)
  } else {
    window.removeEventListener('keydown', handleKeydown)
    if (rafId) cancelAnimationFrame(rafId)
  }
})

watch(selectedYear, (year) => {
  if (props.visible && year) void loadAnnualYear(year)
})

watch(pageIndex, () => {
  if (slides[pageIndex.value]?.id == 'time' && reportData.value.hasData) {
    runMinuteCounter(reportData.value.totalMinutes)
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown)
  if (rafId) cancelAnimationFrame(rafId)
})
</script>

<style lang="less" module>
.overlay {
  position: fixed;
  inset: 0;
  z-index: 9000;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  transition: background 0.65s ease;
  user-select: none;
  font-family: 'PingFang SC', 'Microsoft YaHei', sans-serif;
}
.theme_pastel { background: linear-gradient(155deg, #efe8ff 0%, #faf3fb 48%, #f8e9f5 100%); color: #241d34; }
.theme_lavender { background: linear-gradient(155deg, #e7ddff 0%, #f5efff 52%, #ffeef6 100%); color: #241d34; }
.theme_rose { background: linear-gradient(155deg, #ffe7ef 0%, #f7ebff 52%, #e8eeff 100%); color: #241d34; }
.theme_warm { background: linear-gradient(155deg, #fff1cf 0%, #ffe3c8 50%, #f7e4f2 100%); color: #2a1e18; }
.theme_night { background: linear-gradient(160deg, #0d1433 0%, #162457 52%, #1d1844 100%); color: #f4f6ff; }
.theme_sunset { background: linear-gradient(155deg, #f3ebff 0%, #ffede4 55%, #ffe0cc 100%); color: #241d34; }

.ambientA, .ambientB {
  position: absolute;
  border-radius: 50%;
  filter: blur(80px);
  pointer-events: none;
  opacity: 0.45;
  animation: floatSlow 9s ease-in-out infinite alternate;
}
.ambientA { width: 420px; height: 420px; top: -110px; left: -80px; background: #c5a8ff; }
.ambientB { width: 460px; height: 460px; bottom: -140px; right: -90px; background: #ffab8c; animation-delay: 2s; }

.topBar {
  position: relative;
  z-index: 4;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 28px 8px;
  gap: 16px;
}
.topLeft, .topRight { display: flex; align-items: center; gap: 10px; }
.brandTag {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 1.5px;
  padding: 6px 12px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.24);
  backdrop-filter: blur(10px);
}
.yearSelect {
  border: 1px solid rgba(140, 120, 180, 0.35);
  border-radius: 999px;
  padding: 5px 12px;
  font-size: 12px;
  font-weight: 600;
  background: rgba(255, 255, 255, 0.72);
  color: #241d34;
  cursor: pointer;
}
.progressDots { display: flex; align-items: center; gap: 6px; }
.dot {
  width: 20px;
  height: 4px;
  border-radius: 999px;
  border: 0;
  cursor: pointer;
  background: rgba(125, 115, 160, 0.3);
  transition: all 0.25s ease;
}
.dotPassed { background: rgba(140, 108, 240, 0.58); }
.dotActive { width: 36px; background: #8c5cf6; }

.iconPill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 34px;
  padding: 0 14px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.35);
  background: rgba(255, 255, 255, 0.22);
  backdrop-filter: blur(12px);
  color: inherit;
  font-size: 12px;
  cursor: pointer;
}
.musicDisc {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: rgba(140, 92, 246, 0.22);
  font-size: 11px;
}
.bgmSpinning .musicDisc { animation: spin 5s linear infinite; }
.bgmText { max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.closeBtn {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.35);
  background: rgba(255, 255, 255, 0.22);
  color: inherit;
  font-size: 14px;
  cursor: pointer;
  &:hover { background: rgba(255, 255, 255, 0.42); }
}

.stageWrap {
  position: relative;
  z-index: 3;
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 28px;
  padding: 8px 24px 20px;
}
.navArrow {
  width: 46px;
  height: 46px;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.38);
  background: rgba(255, 255, 255, 0.22);
  backdrop-filter: blur(10px);
  color: inherit;
  font-size: 28px;
  line-height: 1;
  cursor: pointer;
  transition: transform 0.2s, opacity 0.2s;
  &:hover:not(:disabled) { transform: scale(1.08); background: rgba(255, 255, 255, 0.36); }
  &:disabled { opacity: 0.22; cursor: default; }
}

.bookFrame {
  position: relative;
  width: min(460px, 92vw);
  height: min(760px, calc(100vh - 96px));
  border-radius: 30px;
  background: rgba(255, 255, 255, 0.2);
  border: 1px solid rgba(255, 255, 255, 0.42);
  box-shadow: 0 28px 70px rgba(31, 20, 62, 0.18);
  backdrop-filter: blur(16px);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.theme_night .bookFrame {
  background: rgba(15, 24, 64, 0.45);
  border-color: rgba(145, 175, 255, 0.24);
}

.loadingBox, .emptyBox {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 36px;
  gap: 14px;
  p { font-size: 13px; opacity: 0.78; line-height: 1.7; max-width: 310px; }
}
.loadingVinyl {
  width: 68px;
  height: 68px;
  border-radius: 50%;
  border: 6px solid rgba(140, 92, 246, 0.25);
  border-top-color: #8c5cf6;
  animation: spin 1s linear infinite;
}
.emptyBadge {
  font-size: 40px;
  font-weight: 800;
  background: linear-gradient(135deg, #8c5cf6, #ec4899);
  -webkit-background-clip: text;
  color: transparent;
}

.slide {
  position: relative;
  flex: 1;
  min-height: 0;
  padding: 26px 26px 46px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* P1 Cover */
.collageWall {
  position: absolute;
  top: -16px;
  left: -30px;
  right: -30px;
  height: 176px;
  overflow: hidden;
  transform: rotate(-7deg);
  opacity: 0.88;
}
.collageTrackTop {
  display: flex;
  gap: 10px;
  width: max-content;
  animation: marqueeLeft 26s linear infinite;
}
.collageTile {
  width: 82px;
  height: 82px;
  border-radius: 16px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 24px;
  font-weight: 700;
  color: rgba(255, 255, 255, 0.9);
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.14);
  img { width: 100%; height: 100%; object-fit: cover; }
}
.coverCenter {
  margin-top: 158px;
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}
.coverYearBadge {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 2px;
  color: #7c52e6;
  padding: 5px 14px;
  border-radius: 999px;
  background: rgba(140, 92, 246, 0.12);
}
.coverHeadline {
  margin: 18px 0 12px;
  font-size: 36px;
  line-height: 1.28;
  font-weight: 800;
  letter-spacing: 1px;
}
.coverSub { font-size: 13px; opacity: 0.78; b { color: #7c52e6; font-size: 16px; } }
.chapterList {
  margin: 26px 0 28px;
  width: 100%;
  max-width: 280px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  text-align: left;
  font-size: 13px;
  div {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 14px;
    border-radius: 12px;
    background: rgba(255, 255, 255, 0.52);
  }
  span { font-weight: 700; color: #8c5cf6; font-size: 11px; }
  b { letter-spacing: 1px; }
}
.primaryCta {
  border: 0;
  border-radius: 999px;
  padding: 12px 28px;
  font-size: 14px;
  font-weight: 700;
  color: #fff;
  background: linear-gradient(135deg, #8c5cf6, #ec4899);
  box-shadow: 0 10px 26px rgba(140, 92, 246, 0.34);
  cursor: pointer;
  transition: transform 0.2s;
  &:hover:not(:disabled) { transform: translateY(-2px); }
  &:disabled { opacity: 0.6; cursor: default; }
}
.secondaryCta {
  border: 1px solid rgba(110, 90, 150, 0.28);
  border-radius: 999px;
  padding: 11px 18px;
  font-size: 13px;
  font-weight: 600;
  color: inherit;
  background: rgba(255, 255, 255, 0.65);
  cursor: pointer;
}

/* P2 Time */
.vinylArc {
  position: relative;
  height: 170px;
  margin-top: 6px;
}
.arcDisc {
  position: absolute;
  border-radius: 50%;
  overflow: hidden;
  box-shadow: 0 14px 32px rgba(45, 26, 90, 0.22);
  animation: spin 16s linear infinite;
  img { width: 100%; height: 100%; object-fit: cover; opacity: 0.88; }
}
.arcDisc0 { width: 92px; height: 92px; left: -12px; top: 56px; opacity: 0.78; }
.arcDisc1 { width: 124px; height: 124px; left: 54px; top: 18px; z-index: 2; }
.arcDisc2 { width: 146px; height: 146px; left: 148px; top: 4px; z-index: 3; }
.arcDisc3 { width: 118px; height: 118px; right: 32px; top: 30px; z-index: 2; }
.arcDisc4 { width: 86px; height: 86px; right: -16px; top: 68px; opacity: 0.78; }
.discHole {
  position: absolute;
  inset: 50% auto auto 50%;
  width: 24%;
  height: 24%;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.85);
}
.timeCenter { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
.chapterEyebrow { font-size: 11px; font-weight: 700; letter-spacing: 2px; color: #8c5cf6; margin-bottom: 6px; }
.chapterEyebrowLight { font-size: 11px; font-weight: 700; letter-spacing: 2px; color: #9ec5ff; margin-bottom: 6px; }
.labelMuted { font-size: 14px; opacity: 0.72; }
.rollingNumber {
  font-size: 86px;
  font-weight: 800;
  line-height: 1.05;
  margin: 12px 0 6px;
  background: linear-gradient(135deg, #6e48e5, #c858b2);
  -webkit-background-clip: text;
  color: transparent;
  font-variant-numeric: tabular-nums;
}
.unitTag {
  font-size: 13px;
  font-weight: 600;
  padding: 4px 14px;
  border-radius: 999px;
  background: rgba(140, 92, 246, 0.12);
  color: #6e48e5;
}
.timeFacts {
  margin-top: 26px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 14px;
  b { color: #e0527c; font-size: 17px; }
}
.quoteLine { margin-top: 8px; font-size: 13px; opacity: 0.74; font-style: italic; }

/* P3 Calendar & Journal */
.slideHeader { margin-bottom: 14px; h2 { font-size: 22px; font-weight: 800; line-height: 1.3; } }
.slideHeaderLight {
  margin-bottom: 14px;
  h2 { font-size: 24px; font-weight: 800; color: #fff; span { color: #ffd479; margin: 0 4px; } }
}
.subLight { font-size: 12px; color: rgba(220, 232, 255, 0.76); margin-top: 4px; }
.heatmapGrid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px 12px;
  padding: 12px;
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.56);
}
.heatMonth { display: flex; flex-direction: column; gap: 4px; }
.heatMonthLabel { font-size: 10px; font-weight: 700; opacity: 0.65; }
.heatDots { display: grid; grid-template-columns: repeat(7, 1fr); gap: 2.5px; }
.heatDot { width: 100%; aspect-ratio: 1; border-radius: 2px; display: block; }
.heatL0 { background: rgba(140, 120, 175, 0.14); }
.heatL1 { background: rgba(244, 114, 182, 0.38); }
.heatL2 { background: rgba(236, 72, 153, 0.58); }
.heatL3 { background: rgba(168, 85, 247, 0.78); }
.heatL4 { background: #7c3aed; }

.journalBox {
  margin-top: 14px;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 8px;
  transform: rotate(-1.5deg);
}
.journalRow {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-bottom: 6px;
  border-bottom: 1px dashed rgba(130, 110, 170, 0.28);
  animation: fadeSlideIn 0.5s ease both;
}
.journalMonth {
  font-size: 11px;
  font-weight: 700;
  padding: 3px 8px;
  border-radius: 6px;
  background: #fff;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.08);
  flex: none;
}
.journalTape {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 4px 10px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.82);
  font-size: 12px;
  img { width: 22px; height: 22px; border-radius: 6px; object-fit: cover; flex: none; }
  strong { flex: none; }
  span { opacity: 0.7; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
}
.footerCaption { margin-top: auto; font-size: 12px; text-align: center; opacity: 0.78; b { color: #7c3aed; } }
.footerLight { margin-top: auto; font-size: 12px; text-align: center; color: rgba(220, 232, 255, 0.78); }

/* P4 Seasons Stamp */
.stampWrap { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; }
.postageStamp {
  width: 248px;
  padding: 14px;
  background: #fff;
  border-radius: 6px;
  box-shadow: 0 18px 40px rgba(120, 75, 45, 0.2);
  outline: 4px dashed rgba(255, 255, 255, 0.85);
  outline-offset: -2px;
  animation: stampPop 0.6s cubic-bezier(0.22, 1, 0.36, 1) both;
}
.stampPhoto {
  width: 100%;
  aspect-ratio: 1;
  border-radius: 6px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 56px;
  font-weight: 800;
  color: #fff;
  img { width: 100%; height: 100%; object-fit: cover; }
}
.stampMeta {
  margin-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  span { font-size: 10px; font-weight: 700; color: #d97706; }
  strong { font-size: 15px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  small { font-size: 11px; opacity: 0.65; }
}
.seasonQuote { font-size: 13px; text-align: center; opacity: 0.8; max-width: 300px; }
.seasonGrid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.seasonTile {
  border: 2px solid transparent;
  border-radius: 14px;
  padding: 10px 6px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  cursor: pointer;
  color: #251d32;
  transition: transform 0.2s, border-color 0.2s;
  span { font-size: 11px; font-weight: 700; }
  strong { font-size: 19px; font-weight: 800; }
  small { font-size: 10px; opacity: 0.72; }
}
.season_spring { background: linear-gradient(155deg, #c7f7de, #e7ffef); }
.season_summer { background: linear-gradient(155deg, #ffd1dc, #ffeef4); }
.season_autumn { background: linear-gradient(155deg, #ffd8a8, #fff1dc); }
.season_winter { background: linear-gradient(155deg, #c5dcff, #eaf2ff); }
.seasonActive { border-color: #7c3aed; transform: translateY(-3px); }

/* P5 24h Rhythm */
.rhythmChart {
  height: 220px;
  display: flex;
  align-items: flex-end;
  gap: 4px;
  padding: 18px 8px 24px;
  border-radius: 20px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(155, 185, 255, 0.16);
}
.hourCol {
  flex: 1;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  position: relative;
  small { position: absolute; bottom: -20px; font-size: 10px; color: rgba(200, 218, 255, 0.65); }
}
.hourStemWrap { flex: 1; width: 100%; display: flex; align-items: flex-end; justify-content: center; }
.hourStem {
  position: relative;
  width: 3px;
  border-radius: 99px;
  background: linear-gradient(to top, rgba(130, 168, 255, 0.22), #9ec5ff);
  animation: growUp 0.7s ease both;
}
.hourDiamond {
  position: absolute;
  top: -4px;
  left: 50%;
  width: 8px;
  height: 8px;
  transform: translateX(-50%) rotate(45deg);
  background: #e2eeff;
  border-radius: 1.5px;
}
.hourPeak {
  background: linear-gradient(to top, rgba(255, 198, 108, 0.35), #ffd479);
  .hourDiamond { width: 10px; height: 10px; background: #ffd479; box-shadow: 0 0 12px #ffd479; }
}
.nightCard {
  margin-top: 22px;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px;
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(180, 200, 255, 0.2);
}
.nightCover {
  width: 62px;
  height: 62px;
  border-radius: 14px;
  overflow: hidden;
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 26px;
  img { width: 100%; height: 100%; object-fit: cover; }
}
.nightBody {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  strong { font-size: 16px; color: #ffd479; }
  p { font-size: 12px; color: rgba(235, 242, 255, 0.86); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
}
.nightTag { font-size: 10px; letter-spacing: 1px; color: #9ec5ff; font-weight: 700; }

/* P6 Artist Hero */
.loveHeroWrap { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 12px; }
.loveBadge { display: flex; flex-direction: column; align-items: center; gap: 4px; span { font-size: 11px; font-weight: 700; letter-spacing: 2px; color: #b5843a; } svg { animation: pulseHeart 2.4s ease-in-out infinite; } }
.artistSpotlight { position: relative; margin: 12px 0; }
.artistHalo {
  position: absolute;
  inset: -16px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(255, 138, 178, 0.45), rgba(167, 139, 250, 0));
  animation: pulseHeart 3s ease-in-out infinite;
}
.artistAvatarBig {
  position: relative;
  width: 176px;
  height: 176px;
  border-radius: 50%;
  overflow: hidden;
  border: 5px solid rgba(255, 255, 255, 0.92);
  box-shadow: 0 20px 44px rgba(130, 60, 120, 0.25);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 64px;
  font-weight: 800;
  color: #fff;
  animation: stampPop 0.7s cubic-bezier(0.22, 1, 0.36, 1) both;
  img { width: 100%; height: 100%; object-fit: cover; }
}
.artistLaurel { font-size: 28px; font-weight: 800; i { color: #d86c92; font-style: normal; margin: 0 6px; } }
.statChips {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-top: 8px;
  span { padding: 6px 12px; border-radius: 999px; background: rgba(255, 255, 255, 0.65); font-size: 12px; b { color: #b6457b; } }
}

/* P7 Pendant Top 5 */
.pendantStage { position: relative; height: 196px; margin: 4px 0 10px; }
.chainSvg { position: absolute; top: 8px; left: 0; width: 100%; height: 64px; }
.pendantRow { position: relative; z-index: 2; display: flex; justify-content: space-between; align-items: flex-start; padding-top: 26px; }
.pendantItem {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  transform-origin: top center;
  animation: sway 3.4s ease-in-out infinite alternate;
}
.pendantFirst { margin-top: 24px; .pendantFrame { width: 88px; height: 88px; border-width: 4px; } }
.pendantRank { font-size: 10px; font-weight: 800; padding: 2px 7px; border-radius: 999px; background: #df8e79; color: #fff; }
.pendantFrame {
  width: 60px;
  height: 60px;
  border-radius: 50%;
  border: 3px solid #f0b5a4;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 22px;
  font-weight: 700;
  color: #fff;
  box-shadow: 0 10px 24px rgba(180, 100, 90, 0.24);
  img { width: 100%; height: 100%; object-fit: cover; }
}
.artistList {
  display: flex;
  flex-direction: column;
  gap: 10px;
  li {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 11px 14px;
    border-radius: 14px;
    background: rgba(255, 255, 255, 0.62);
    strong { flex: 1; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    small { font-size: 11px; opacity: 0.7; }
  }
}
.listIdx { font-weight: 800; color: #8c5cf6; width: 26px; }

/* P8 Song Hero 3D Vinyl */
.tiltedDiscScene { flex: 1; display: flex; align-items: center; justify-content: center; perspective: 800px; }
.tiltedDisc {
  position: relative;
  width: 220px;
  height: 220px;
  border-radius: 50%;
  overflow: hidden;
  border: 6px solid rgba(255, 255, 255, 0.9);
  box-shadow: 0 26px 48px rgba(70, 50, 130, 0.26);
  transform: rotateX(22deg) rotateZ(-14deg);
  display: flex;
  align-items: center;
  justify-content: center;
  img { width: 100%; height: 100%; object-fit: cover; }
}
.discSpinActive { animation: tiltedSpin 12s linear infinite; }
.discInitial { font-size: 72px; font-weight: 800; color: #fff; }
.discCenterRing {
  position: absolute;
  width: 52px;
  height: 52px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.85);
  border: 10px solid rgba(30, 22, 50, 0.35);
}
.songHeroInfo {
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  h3 { font-size: 24px; font-weight: 800; }
}
.songSinger { font-size: 14px; opacity: 0.72; }
.songStatsBox {
  width: 100%;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin: 10px 0;
  div { padding: 10px 6px; border-radius: 14px; background: rgba(255, 255, 255, 0.62); display: flex; flex-direction: column; gap: 4px; }
  span { font-size: 10px; opacity: 0.68; }
  strong { font-size: 15px; color: #6e48e5; }
}
.playNowBtn {
  border: 0;
  border-radius: 999px;
  padding: 9px 22px;
  font-size: 12px;
  font-weight: 700;
  color: #fff;
  background: linear-gradient(135deg, #7c52e6, #d946ef);
  cursor: pointer;
}

/* P9 Top 10 */
.top10Layout { position: relative; flex: 1; display: flex; min-height: 0; }
.top10List {
  flex: 1;
  min-width: 0;
  padding-right: 76px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  overflow-y: auto;
}
.top10Row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.56);
  cursor: pointer;
  transition: background 0.18s;
  &:hover { background: rgba(255, 255, 255, 0.88); }
}
.top10Idx { font-size: 11px; font-weight: 800; color: #7c3aed; width: 22px; flex: none; }
.top10Meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  strong, small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  strong { font-size: 12.5px; }
  small { font-size: 10px; opacity: 0.66; }
}
.top10Count { font-size: 10px; font-weight: 700; color: #7c3aed; flex: none; }
.sideDiscs {
  position: absolute;
  right: -36px;
  top: 8px;
  bottom: 8px;
  width: 106px;
  display: flex;
  flex-direction: column;
  justify-content: space-around;
  pointer-events: none;
}
.sideDisc {
  width: 96px;
  height: 96px;
  border-radius: 50%;
  overflow: hidden;
  border: 3px solid rgba(255, 255, 255, 0.85);
  box-shadow: 0 10px 26px rgba(45, 30, 80, 0.22);
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 26px;
  font-weight: 700;
  animation: spin 20s linear infinite;
  img { width: 100%; height: 100%; object-fit: cover; }
}

/* P10 Journey Lamp & Marquee */
.lampBeam {
  position: absolute;
  top: -30px;
  right: -20px;
  width: 340px;
  height: 440px;
  background: radial-gradient(ellipse at 72% 24%, rgba(255, 219, 134, 0.42), rgba(255, 198, 108, 0.1) 48%, rgba(16, 26, 72, 0) 74%);
  pointer-events: none;
}
.keywordCloud {
  position: relative;
  z-index: 2;
  display: flex;
  flex-wrap: wrap;
  gap: 10px 14px;
  padding: 12px 6px 18px;
}
.kwItem {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  padding: 6px 14px;
  border-radius: 999px;
  background: rgba(255, 232, 168, 0.14);
  border: 1px solid rgba(255, 220, 138, 0.28);
  animation: fadeSlideIn 0.55s ease both;
  strong { font-size: 18px; color: #ffe7a8; }
  span { font-size: 11px; color: rgba(255, 236, 190, 0.72); }
}
.kwPrimary {
  background: rgba(255, 212, 120, 0.24);
  strong { font-size: 26px; color: #fff6d6; }
}
.marqueeBox {
  margin: 12px -26px;
  padding: 14px 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow: hidden;
  border-top: 1px solid rgba(160, 190, 255, 0.16);
  border-bottom: 1px solid rgba(160, 190, 255, 0.16);
}
.marqueeRow {
  display: flex;
  gap: 22px;
  width: max-content;
  font-size: 22px;
  font-weight: 800;
  color: rgba(130, 160, 255, 0.28);
  animation: marqueeLeft 22s linear infinite;
}
.marqueeReverse { animation-name: marqueeRight; }
.marqueeLit { color: #ffe57f; text-shadow: 0 0 18px rgba(255, 229, 127, 0.55); }
.sourcePills { margin-top: auto; display: flex; flex-wrap: wrap; gap: 8px; }
.sourceChip {
  border: 1px solid rgba(155, 185, 255, 0.3);
  border-radius: 999px;
  padding: 6px 12px;
  font-size: 11px;
  color: #d8e6ff;
  background: rgba(255, 255, 255, 0.08);
  cursor: pointer;
}
.sourceChipActive { background: #ffe57f; color: #162048; border-color: #ffe57f; font-weight: 700; }

/* P11 Achievements */
.achievementGrid { display: flex; flex-direction: column; gap: 12px; flex: 1; justify-content: center; }
.sealCard {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px;
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.72);
  box-shadow: 0 10px 24px rgba(90, 70, 140, 0.1);
  animation: fadeSlideIn 0.55s ease both;
}
.waxSeal {
  width: 58px;
  height: 58px;
  border-radius: 50%;
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: #5b3305;
  font-weight: 800;
  box-shadow: inset 0 2px 6px rgba(255, 255, 255, 0.7), 0 6px 14px rgba(180, 120, 30, 0.3);
  span { font-size: 20px; line-height: 1; }
  small { font-size: 9px; }
}
.sealBody {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
  strong { font-size: 15px; }
  p { font-size: 12px; opacity: 0.72; }
  em { font-style: normal; font-size: 11px; font-weight: 700; color: #7c3aed; }
}
.ageBanner {
  margin-top: 12px;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px 16px;
  border-radius: 16px;
  background: rgba(140, 92, 246, 0.12);
  strong { font-size: 13px; }
  p { font-size: 11px; opacity: 0.75; margin-top: 2px; }
}
.ageNum {
  font-size: 32px;
  font-weight: 800;
  color: #7c3aed;
  flex: none;
  span { font-size: 13px; margin-left: 2px; }
}

/* P12 Finale Personality Card */
.finaleHead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
  span { font-size: 14px; font-weight: 800; }
}
.privacyToggle { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; opacity: 0.78; cursor: pointer; }
.personalityCard {
  flex: 1;
  border-radius: 26px;
  padding: 20px;
  background: linear-gradient(155deg, #ffa46e 0%, #f97745 45%, #f05a37 82%, #ff9b6a 100%);
  color: #1f161f;
  box-shadow: 0 18px 40px rgba(240, 90, 55, 0.3);
  display: flex;
  flex-direction: column;
  gap: 10px;
  animation: stampPop 0.65s cubic-bezier(0.22, 1, 0.36, 1) both;
}
.pCardTop {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  h2 { font-size: 27px; font-weight: 900; line-height: 1.15; }
}
.pSoulPill {
  font-size: 11px;
  font-weight: 700;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.28);
  color: #fff;
  flex: none;
}
.pTagline { font-size: 12px; font-weight: 600; opacity: 0.86; }
.pDims {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: #fff;
  padding-bottom: 8px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.28);
}
.pMiddle { display: flex; align-items: center; gap: 12px; }
.pGrid {
  flex: 1;
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px 8px;
  div { display: flex; flex-direction: column; gap: 2px; }
  small { font-size: 10px; opacity: 0.72; }
  strong { font-size: 17px; font-weight: 800; }
}
.pMiniVinyl {
  position: relative;
  width: 88px;
  height: 88px;
  border-radius: 50%;
  border: 6px solid #1e1824;
  overflow: hidden;
  flex: none;
  animation: spin 10s linear infinite;
  img { width: 100%; height: 100%; object-fit: cover; }
  i { position: absolute; inset: 50% auto auto 50%; width: 16px; height: 16px; transform: translate(-50%, -50%); border-radius: 50%; background: #fff6ee; }
}
.pHighlight {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 0;
  border-top: 1px solid rgba(255, 255, 255, 0.28);
  border-bottom: 1px solid rgba(255, 255, 255, 0.28);
  color: #fff;
  div { display: flex; flex-direction: column; gap: 2px; }
  small { font-size: 10px; opacity: 0.85; }
  strong { font-size: 21px; font-weight: 800; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
}
.pFooter {
  margin-top: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
  font-weight: 700;
  em { font-style: normal; opacity: 0.65; }
}
.finaleActions { margin-top: 12px; display: flex; gap: 8px; justify-content: center; flex-wrap: wrap; }
.exportTip { margin-top: 6px; font-size: 11px; text-align: center; color: #7c3aed; font-weight: 600; }

.swipeCue {
  position: absolute;
  bottom: 10px;
  left: 0;
  right: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  font-size: 11px;
  opacity: 0.64;
  cursor: pointer;
  i { font-style: normal; font-size: 16px; line-height: 1; animation: bounceDown 1.6s ease-in-out infinite; }
}

/* Transitions & Animations */
:global(.slide-up-enter-active), :global(.slide-up-leave-active),
:global(.slide-down-enter-active), :global(.slide-down-leave-active) {
  transition: opacity 0.34s ease, transform 0.34s cubic-bezier(0.22, 1, 0.36, 1);
}
:global(.slide-up-enter-from) { opacity: 0; transform: translateY(34px) scale(0.98); }
:global(.slide-up-leave-to) { opacity: 0; transform: translateY(-28px) scale(0.98); }
:global(.slide-down-enter-from) { opacity: 0; transform: translateY(-34px) scale(0.98); }
:global(.slide-down-leave-to) { opacity: 0; transform: translateY(28px) scale(0.98); }

@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
@keyframes tiltedSpin {
  from { transform: rotateX(22deg) rotateZ(0deg); }
  to { transform: rotateX(22deg) rotateZ(360deg); }
}
@keyframes floatSlow { from { transform: translate(0, 0); } to { transform: translate(24px, 18px); } }
@keyframes marqueeLeft { from { transform: translateX(0); } to { transform: translateX(-50%); } }
@keyframes marqueeRight { from { transform: translateX(-50%); } to { transform: translateX(0); } }
@keyframes fadeSlideIn { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
@keyframes stampPop { from { opacity: 0; transform: scale(0.86) rotate(-3deg); } to { opacity: 1; transform: scale(1) rotate(0deg); } }
@keyframes pulseHeart { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.08); } }
@keyframes sway { from { transform: rotate(-4deg); } to { transform: rotate(4deg); } }
@keyframes growUp { from { height: 0; opacity: 0.2; } to { opacity: 1; } }
@keyframes bounceDown { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(4px); } }
</style>
