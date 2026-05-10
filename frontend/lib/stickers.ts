export interface StickerDef {
  id: string;
  label: string;
  url: string;
}

export const STICKER_PACK: StickerDef[] = [
  { id: "smile", label: "笑臉", url: "/stickers/smile.svg" },
  { id: "heart", label: "愛心", url: "/stickers/heart.svg" },
  { id: "thumbs-up", label: "讚", url: "/stickers/thumbs-up.svg" },
  { id: "fire", label: "火", url: "/stickers/fire.svg" },
  { id: "party", label: "派對", url: "/stickers/party.svg" },
  { id: "thinking", label: "思考", url: "/stickers/thinking.svg" },
  { id: "sleep", label: "想睡", url: "/stickers/sleep.svg" },
  { id: "check", label: "完成", url: "/stickers/check.svg" },
  { id: "question", label: "疑問", url: "/stickers/question.svg" },
];

const _byId = new Map(STICKER_PACK.map((s) => [s.id, s]));

export function getSticker(id: string): StickerDef | undefined {
  return _byId.get(id);
}
