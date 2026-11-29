export const avatarUrlFor = (author: { id: string; identity?: { avatarUrl?: string } }) =>
  author.identity?.avatarUrl ||
  `https://api.dicebear.com/9.x/notionists-neutral/svg?seed=${encodeURIComponent(author.id)}&backgroundColor=ffdfbf,ffd5dc,d1d4f9,c0aede,b6e3f4&backgroundType=solid`;

export const shortId = (value: string) => `${value.slice(0, 6)}…${value.slice(-4)}`;
