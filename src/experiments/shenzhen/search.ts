import type { SearchEntry } from './types'

const synonyms: Record<string, string[]> = {
  dining: ['餐饮', '餐厅', '美食', '咖啡', '火锅', '烧烤', '奶茶', '快餐', '面包', 'restaurant', 'cafe', 'coffee', 'food'],
  shopping: ['购物', '商场', '超市', '便利店', '服装', '数码', '家居', 'mall', 'shop', 'store', 'supermarket'],
  life: ['生活', '理发', '美容', '洗衣', '健身', '药店', '银行', '快递', 'bank', 'salon', 'laundry', 'fitness'],
  office: ['办公', '公司', '写字楼', '联合办公', 'office', 'company', 'business'],
  education: ['教育', '学校', '幼儿园', '培训', '图书馆', 'school', 'education', 'library'],
  medical: ['医疗', '医院', '诊所', '牙科', '社康', 'hospital', 'clinic', 'medical'],
  public: ['公共', '公园', '地铁', '公交', '博物馆', '政府', 'park', 'metro', 'museum', 'public'],
}

export function normalize(value: string) {
  return value.toLocaleLowerCase().replace(/[\s·•,，。/\\-]+/g, '')
}

export function searchEntries(entries: SearchEntry[], query: string, limit = 18): SearchEntry[] {
  const needle = normalize(query)
  if (!needle) return []
  const categoryMatches = new Set(
    Object.entries(synonyms)
      .filter(([, words]) => words.some(word => normalize(word).includes(needle) || needle.includes(normalize(word))))
      .map(([category]) => category),
  )
  const scored: { entry: SearchEntry; score: number }[] = []
  for (const entry of entries) {
    const name = normalize(entry.name)
    const en = normalize(entry.en ?? '')
    let score = 0
    if (name === needle || en === needle) score = 120
    else if (name.startsWith(needle) || en.startsWith(needle)) score = 96
    else if (name.includes(needle) || en.includes(needle)) score = 72
    else if (entry.category && normalize(entry.category).includes(needle)) score = 48
    if (categoryMatches.has(entry.category)) score = Math.max(score, 58)
    if (!score) continue
    if (entry.type === 'district') score += 16
    if (entry.type === 'place') score += 9
    if (entry.type === 'road') score += 4
    if (entry.type === 'poi') score += Math.max(0, 6 - Math.min(6, entry.rank ?? 6))
    scored.push({ entry, score })
  }
  scored.sort((a, b) => b.score - a.score || a.entry.name.localeCompare(b.entry.name))
  return scored.slice(0, limit).map(item => item.entry)
}
