import type { ChatLine } from './chat.ts'
import type { PdfPage } from './pdf/open.ts'
import type { PdfReport } from './pdf/report.ts'

export const MAX_FILES = 10

export interface PdfInfo { pages: Omit<PdfPage, 'image' | 'segments'>[]; first: number; total: number; report: PdfReport }
/** One file of a mixed set. Its images follow each other in the set. */
export interface SetFile {
  kind: 'picture' | 'pdf' | 'chat'
  count: number
  pdf?: PdfInfo
  /** For a chat: where each line of each page is drawn. */
  lines?: ChatLine[][]
  /** For a chat: how many letters are taken after it, counting the chats before it. */
  people?: number
}

/** The file number of every image, which is all a reviewer learns about the files. */
export const fileNumbers = (files: readonly SetFile[]) => files.flatMap((f, i) => Array<number>(f.count).fill(i + 1))
/** Where a file's images start, counted from 1. */
export const startOf = (files: readonly SetFile[], index: number) => files.slice(0, index).reduce((n, f) => n + f.count, 1)

const KIND = { picture: 'Picture', pdf: 'PDF', chat: 'Chat' }
/** "PDF", or "PDF 2" when there are several. The real file names stay out of sight, because they often hold a name too. */
export function fileLabel(files: readonly SetFile[], index: number) {
  const { kind } = files[index]!
  const alike = files.filter((f) => f.kind === kind)
  return KIND[kind] + (alike.length > 1 ? ` ${alike.indexOf(files[index]!) + 1}` : '')
}
export function pageNames(files: readonly SetFile[]): { file: number; name: string; short: string }[] {
  return files.flatMap((f, file) => Array.from({ length: f.count }, (_, i) => {
    const label = fileLabel(files, file), page = (f.pdf?.first ?? 1) + i
    return f.count > 1 ? { file, name: `${label}, page ${page}`, short: `${label} · ${page}` } : { file, name: label, short: label }
  }))
}
/** A page name in the middle of a sentence. */
export const midway = (name: string) => (name.startsWith('PDF') ? name : name[0]!.toLowerCase() + name.slice(1))
export const saveName = (files: readonly SetFile[], index: number) =>
  `sharecut-${fileLabel(files, index).toLowerCase().replace(' ', '-')}.${{ picture: 'png', pdf: 'pdf', chat: 'txt' }[files[index]!.kind]}`

export const isChat = (file: Blob) => file.type === 'text/plain' || /\.txt$/i.test((file as File).name ?? '')
