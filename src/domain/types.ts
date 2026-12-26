export interface Poem {
  id: string
  title: string
  titleUpdatedAt: number
  createdAt: number
}

export interface Version {
  id: string
  poemId: string
  parentId: string | null
  name: string
  nameUpdatedAt: number
  text: string
  createdAt: number
}

export interface Draft {
  poemId: string
  baseVersionId: string | null
  text: string
  updatedAt: number
}
