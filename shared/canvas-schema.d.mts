export type CanvasLayout = 'regular' | 'wide';
export function validateCanvasSpec(spec:unknown):{id:string;title:string;html:string;height:number;layout?:CanvasLayout};
