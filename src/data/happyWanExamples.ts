export type HappyWanMode = 'text' | 'image' | 'reference' | 'edit' | 'extend';

export const HAPPY_WAN_MODEL_ID = 'happy-wan';
export const HAPPY_WAN_MIN_SECONDS = 2;
export const HAPPY_WAN_MAX_SECONDS = 45;

export const HAPPY_WAN_RATES = {
  '480p': 0.055,
  '720p': 0.11,
  '1080p': 0.22,
} as const;

export const HAPPY_WAN_ASPECTS = ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'] as const;

export interface HappyWanExample {
  mode: HappyWanMode;
  prompt: string;
  startImageUrl?: string;
  outputUrl: string;
  posterUrl: string;
  duration: number;
}

export const HAPPY_WAN_EXAMPLES: Record<'text' | 'image', HappyWanExample> = {
  text: {
    mode: 'text',
    prompt: 'Cinematic tracking shot through a neon-lit rain-soaked Tokyo alleyway at night, steam rising from a small ramen counter as warm amber lantern light reflects on wet cobblestones, gentle rain and quiet street ambience',
    outputUrl: '/video-gallery/happy-wan/text-output.mp4',
    posterUrl: '/video-gallery/happy-wan/text-poster.jpg',
    duration: 5,
  },
  image: {
    mode: 'image',
    prompt: 'Slow smooth camera push-in as delicate curls of steam rise from the ceramic pour-over coffee dripper, golden morning sunbeams shifting softly across the wood counter, calm cafe ambience and gentle trickling coffee',
    startImageUrl: '/video-gallery/happy-wan/image-input.jpg',
    outputUrl: '/video-gallery/happy-wan/image-output.mp4',
    posterUrl: '/video-gallery/happy-wan/image-poster.jpg',
    duration: 5,
  },
};
