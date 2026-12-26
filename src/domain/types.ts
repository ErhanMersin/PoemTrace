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
  /** Its place among the versions with the same parent, once the user has put them in order. */
  rank?: Rank
}

export interface Rank {
  position: number
  updatedAt: number
}

export interface Draft {
  poemId: string
  baseVersionId: string | null
  text: string
  updatedAt: number
}
