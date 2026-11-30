export type Book = {
  id: string
  title: string
  author: string
  language: string
  source: "gutenberg" | "wikisource"
  sourceUrl: string
  rights: string
  cover?: string
  description?: string
  subjects?: string[]
}

export type BooksPage = {
  books: Book[]
  page: number
  hasMore: boolean
  total: number
  limited?: boolean
}
