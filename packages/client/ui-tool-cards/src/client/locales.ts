/** `toolCards` namespace dictionaries for the product tool cards. */

/** Dictionary namespace owned by this plugin. */
export const NS = 'toolCards'

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh = {
  'card.running': '正在处理',
  'card.unavailable': '此结果的交互卡片不可用',
  'image.studioTitle': '生成结果',
  'image.studioSeed': '种子 {seed}',
  'image.studioHint': '图片已存到工作区，点开可看大图；这个种子能原样复现同一张',
} satisfies Record<string, string>

/** The toolCards namespace key union. */
export type ToolCardsKey = keyof typeof zh

/** English dictionary, checked complete against the zh key set. */
export const en = {
  'card.running': 'Working',
  'card.unavailable': 'The interactive card for this result is unavailable',
  'image.studioTitle': 'Generated',
  'image.studioSeed': 'seed {seed}',
  'image.studioHint': 'Saved to the workspace — open it for the full size; the seed reproduces this exact image',
} satisfies Record<string, string>

/** Japanese dictionary. */
export const ja = {
  'card.running': '処理中',
  'card.unavailable': 'この結果のインタラクティブカードは利用できません',
  'image.studioTitle': '生成結果',
  'image.studioSeed': 'シード {seed}',
  'image.studioHint': '画像はワークスペースに保存済み。開くと拡大表示されます。同じシードで同じ画像を再現できます',
} satisfies Record<ToolCardsKey, string>

/** Spanish dictionary. */
export const es = {
  'card.running': 'Procesando',
  'card.unavailable': 'La tarjeta interactiva de este resultado no está disponible',
  'image.studioTitle': 'Generado',
  'image.studioSeed': 'semilla {seed}',
  'image.studioHint': 'Guardada en el espacio de trabajo: ábrela para verla en grande; la semilla reproduce exactamente esta imagen',
} satisfies Record<ToolCardsKey, string>

/** French dictionary. */
export const fr = {
  'card.running': 'En cours',
  'card.unavailable': "La carte interactive de ce résultat n'est pas disponible",
  'image.studioTitle': 'Généré',
  'image.studioSeed': 'graine {seed}',
  'image.studioHint': "Enregistrée dans l'espace de travail — ouvrez-la en grand ; la graine reproduit exactement cette image",
} satisfies Record<ToolCardsKey, string>

/** German dictionary. */
export const de = {
  'card.running': 'In Bearbeitung',
  'card.unavailable': 'Die interaktive Karte für dieses Ergebnis ist nicht verfügbar',
  'image.studioTitle': 'Generiert',
  'image.studioSeed': 'Seed {seed}',
  'image.studioHint': 'Im Arbeitsbereich gespeichert — für die volle Größe öffnen; der Seed reproduziert genau dieses Bild',
} satisfies Record<ToolCardsKey, string>

/** Russian dictionary. */
export const ru = {
  'card.running': 'Обработка',
  'card.unavailable': 'Интерактивная карточка для этого результата недоступна',
  'image.studioTitle': 'Результат',
  'image.studioSeed': 'seed {seed}',
  'image.studioHint': 'Сохранено в рабочей области — откройте для полного размера; seed воспроизводит именно это изображение',
} satisfies Record<ToolCardsKey, string>

/** Portuguese dictionary. */
export const pt = {
  'card.running': 'Processando',
  'card.unavailable': 'O cartão interativo deste resultado não está disponível',
  'image.studioTitle': 'Gerado',
  'image.studioSeed': 'semente {seed}',
  'image.studioHint': 'Salva no espaço de trabalho — abra para o tamanho completo; a semente reproduz exatamente esta imagem',
} satisfies Record<ToolCardsKey, string>
