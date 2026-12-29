import type {Entry,Source,Change} from './api'
export function eligible(f:Entry):boolean
export function secret(text:string):boolean
export function newPath(path:string):boolean
export function resolveEdits(files:Source[],edits:{path:string,old:string,replacement:string}[]):Change[]
