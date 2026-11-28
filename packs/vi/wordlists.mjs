export const stopWords = new Set([
  'và', 'là', 'của', 'cho', 'một', 'những', 'các', 'cái', 'điều', 'khi', 'thì', 'mà', 'với', 'trong', 'ra', 'vào',
  'để', 'từ', 'đến', 'về', 'như', 'vậy', 'này', 'đó', 'kia', 'gì', 'sao', 'thế', 'nào', 'có', 'không', 'được',
  'người', 'ta', 'chúng', 'mình', 'bạn', 'họ', 'nó', 'ở', 'tại', 'bằng', 'vì', 'nên', 'nếu', 'nhưng', 'hay', 'hoặc',
])
export const filler = /\b(?:rõ ràng|rất đơn giản|như bạn thấy|không thể phủ nhận|như chúng ta đều biết|dễ thấy rằng|hiển nhiên là)\b/giu
export const visualDeixis = /\b(?:như (?:bạn|các bạn) (?:thấy|đã biết)|ở (?:đây|trên)|trên (?:màn hình|hình)|dưới đây|xem hình|theo hình)\b/giu
export const settingTopics = {
  visualStyle: /style|phong cách|giao diện|kiểu hình|hình ảnh|màu|look|theme/iu,
  voicePackage: /giọng|voice|người đọc|đọc/iu,
  tempo: /tempo|tốc độ|nhanh|chậm|speed|pace/iu,
  pacing: /nghỉ|ngắt|khoảng lặng|nhịp|pause|pacing|gap/iu,
}
export function claimSignals(parsed, digits) {
  const signals = []
  const wordNumber = '(?:không|một|hai|ba|bốn|tư|năm|lăm|sáu|bảy|tám|chín|mười|mươi|trăm|nghìn|ngàn|triệu|tỷ|tỉ)'
  const measuredUnit = '(?:độ|phần trăm|mét|ki-lô-mét|km|ki-lô-gam|kg|gam|giây|phút|giờ|đồng|xu|lần)'
  const measured = new RegExp(`(?<!\\p{L})${wordNumber}(?:\\s+${wordNumber})*\\s+${measuredUnit}(?!\\p{L})`, 'iu').exec(parsed.normalizedSpoken)
  if (measured !== null) signals.push({ kind: 'measured-quantity', value: measured[0] })
  const percentWords = /(?<!\p{L})phần\s+(?:trăm|nghìn)(?!\p{L})/iu.exec(parsed.normalizedSpoken)
  if (percentWords !== null && digits.length === 0) signals.push({ kind: 'percentage-words', value: percentWords[0] })
  return signals
}
export const textHero = value => /^(?:(?:the|a|an|this|that|các|những|một|cái)\s+)*(?:nhãn|chữ|dòng\s+chữ|tiêu\s+đề|từ\s+khóa|chú\s+thích|labels?|captions?|titles?|words?)(?=$|[^\p{L}\p{N}_])/u.test(normalized(value))
export const labelTerms = /\b(?:labels?|captions?|titles?|text|words?|drawn|displayed|shown|writes?|renders?)\b|nhãn|chú\s+thích|tiêu\s+đề|dòng\s+chữ|hiện|hiển\s+thị|viết|vẽ/iu
const normalized = value => String(value ?? '').normalize('NFC').toLowerCase().trim()
