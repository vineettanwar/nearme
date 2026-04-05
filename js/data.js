/* ============================================================
   NearMe — Category & Data Definitions
   ============================================================ */

export const CATEGORIES = [
  { id: 'sports',    emoji: '⚽', label: 'Sports',    color: '#00B894' },
  { id: 'music',     emoji: '🎵', label: 'Music',     color: '#6C5CE7' },
  { id: 'food',      emoji: '🍕', label: 'Food',      color: '#FDCB6E' },
  { id: 'gaming',    emoji: '🎮', label: 'Gaming',    color: '#E17055' },
  { id: 'art',       emoji: '🎨', label: 'Art',       color: '#FD79A8' },
  { id: 'fitness',   emoji: '💪', label: 'Fitness',   color: '#00CEC9' },
  { id: 'study',     emoji: '📚', label: 'Study',     color: '#A29BFE' },
  { id: 'outdoors',  emoji: '🌿', label: 'Outdoors',  color: '#55EFC4' },
  { id: 'social',    emoji: '🎉', label: 'Social',    color: '#FF7675' },
  { id: 'tech',      emoji: '💻', label: 'Tech',      color: '#74B9FF' },
  { id: 'pets',      emoji: '🐾', label: 'Pets',      color: '#FFEAA7' },
  { id: 'other',     emoji: '✨', label: 'Other',     color: '#DFE6E9' },
];

export function getCategoryById(id) {
  return CATEGORIES.find(c => c.id === id) || CATEGORIES[CATEGORIES.length - 1];
}

/* ============================================================
   Avatar colour helpers
   ============================================================ */

const AVATAR_COLORS = [
  '#6C5CE7', '#00CEC9', '#FD79A8', '#FDCB6E',
  '#FF7675', '#A29BFE', '#55EFC4', '#E17055',
  '#74B9FF', '#00B894', '#FAB1A0', '#81ECEC',
];

export function avatarColor(name) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

export function avatarInitial(name) {
  return name.charAt(0).toUpperCase();
}
