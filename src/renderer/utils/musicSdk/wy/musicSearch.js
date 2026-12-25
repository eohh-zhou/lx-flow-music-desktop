import { httpFetch } from '../../request'
import { sizeFormate, formatPlayTime } from '../../index'
import { eapiRequest } from './utils/index'

export default {
  limit: 30,
  total: 0,
  page: 0,
  allPage: 1,
  async musicSearch(str, page, limit) {
    const offset = limit * (page - 1)
    const total = page == 1
    try {
      const searchRequest = eapiRequest('/api/cloudsearch/pc', {
        s: str,
        type: 1, // 1: 单曲, 10: 专辑, 100: 歌手, 1000: 歌单, 1002: 用户, 1004: MV, 1006: 歌词, 1009: 电台, 1014: 视频
        limit,
        total,
        offset,
      })
      const { body } = await searchRequest.promise
      if (body && body.code === 200 && body.result) return body
    } catch {}

    // Fallback to public cloudsearch endpoint if EAPI batch endpoint fails or is rate-limited
    const query = `s=${encodeURIComponent(str)}&type=1&limit=${limit}&offset=${offset}&total=${total}`
    const fallbackRequest = httpFetch(`https://music.163.com/api/cloudsearch/pc?${query}`, {
      method: 'get',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Referer: 'https://music.163.com/',
        origin: 'https://music.163.com',
      },
    })
    return fallbackRequest.promise.then(({ body }) => body)
  },
  getSinger(singers) {
    if (!Array.isArray(singers)) return ''
    const arr = []
    singers.forEach(singer => {
      if (singer?.name) arr.push(singer.name)
    })
    return arr.join('、')
  },
  handleResult(rawList) {
    // console.log(rawList)
    if (!Array.isArray(rawList)) return []
    return rawList.map(rawItem => {
      const item = rawItem?.baseInfo?.simpleSongData ?? rawItem
      if (!item || !item.id) return null
      const types = []
      const _types = {}
      let size
      const privilege = item.privilege || {}

      if (privilege.maxBrLevel == 'hires' || item.hr) {
        size = item.hr ? sizeFormate(item.hr.size) : null
        types.push({ type: 'flac24bit', size })
        _types.flac24bit = {
          size,
        }
      }
      switch (privilege.maxbr) {
        case 999000:
          size = item.sq ? sizeFormate(item.sq.size) : null
          types.push({ type: 'flac', size })
          _types.flac = {
            size,
          }
        case 320000:
          size = item.h ? sizeFormate(item.h.size) : null
          types.push({ type: '320k', size })
          _types['320k'] = {
            size,
          }
        case 192000:
        case 128000:
          size = item.l ? sizeFormate(item.l.size) : null
          types.push({ type: '128k', size })
          _types['128k'] = {
            size,
          }
          break
        default:
          if (item.sq && !_types.flac) {
            size = sizeFormate(item.sq.size)
            types.push({ type: 'flac', size })
            _types.flac = { size }
          }
          if (item.h && !_types['320k']) {
            size = sizeFormate(item.h.size)
            types.push({ type: '320k', size })
            _types['320k'] = { size }
          }
          if ((item.m || item.l) && !_types['128k']) {
            size = sizeFormate((item.m || item.l).size)
            types.push({ type: '128k', size })
            _types['128k'] = { size }
          }
          break
      }

      types.reverse()

      const album = item.al || item.album || {}
      return {
        singer: this.getSinger(item.ar || item.artists),
        name: item.name || '',
        albumName: album.name || '',
        albumId: album.id || '',
        source: 'wy',
        interval: formatPlayTime((item.dt || item.duration || 0) / 1000),
        songmid: item.id,
        img: album.picUrl || '',
        lrc: null,
        types,
        _types,
        typeUrl: {},
      }
    }).filter(Boolean)
  },
  search(str, page = 1, limit, retryNum = 0) {
    if (++retryNum > 3) return Promise.reject(new Error('try max num'))
    if (limit == null) limit = this.limit
    return this.musicSearch(str, page, limit).then(result => {
      // console.log(result)
      if (!result || result.code !== 200) return this.search(str, page, limit, retryNum)
      const rawSongs = result.result?.songs ?? result.data?.resources ?? []
      const list = this.handleResult(rawSongs)
      // console.log(list)

      if (list == null) return this.search(str, page, limit, retryNum)

      this.total = result.result?.songCount ?? result.data?.totalCount ?? list.length
      this.page = page
      this.allPage = this.total ? Math.ceil(this.total / this.limit) : 0

      return {
        list,
        allPage: this.allPage,
        limit: this.limit,
        total: this.total,
        source: 'wy',
      }
      // return result.data
    })
  },
}
