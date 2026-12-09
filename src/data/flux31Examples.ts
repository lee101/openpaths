export type Flux31Mode = 'text' | 'edit';

export const FLUX31_ASPECTS = [
  'auto', '21:9', '2:1', '16:9', '3:2', '7:5', '4:3', '5:4', '1:1', '4:5', '3:4', '5:7', '2:3', '9:16', '1:2',
] as const;

export const FLUX31_RESOLUTIONS = ['1k', '2k', '4k'] as const;
export type Flux31Resolution = (typeof FLUX31_RESOLUTIONS)[number];

export const FLUX31_RATES: Record<string, Record<Flux31Resolution, number>> = {
  'flux-3.1-image': { '1k': 0.033, '2k': 0.066, '4k': 0.308 },
  'flux-3.1-fast': { '1k': 0.017, '2k': 0.044, '4k': 0.121 },
};

export interface Flux31Example {
  mode: Flux31Mode;
  label: string;
  prompt: string;
  inputUrls?: string[];
  outputUrl: string;
  aspectRatio: (typeof FLUX31_ASPECTS)[number];
  resolution: Flux31Resolution;
}

export const FLUX31_EXAMPLES: Record<string, Record<Flux31Mode, Flux31Example>> = {
  'flux-3.1-image': {
    text: {
      mode: 'text',
      label: 'Text → Image',
      prompt: "Editorial photograph of a sunlit Japanese coffee roastery counter, ceramic pour-over dripper steaming beside a matte cream coffee bag with crisp black serif typography reading 'OPENPATHS ROASTERS', warm morning shadows, 35mm film photography",
      outputUrl: '/image-gallery/flux-3.1/t2i-output.jpg',
      aspectRatio: '16:9',
      resolution: '1k',
    },
    edit: {
      mode: 'edit',
      label: 'Edit Image',
      prompt: "Transform the morning daylight into rainy twilight blue hour with warm glowing tungsten pendant lamps reflecting on wet window glass, and change the coffee bag label text to 'NIGHT SHIFT ESPRESSO' while keeping the pour-over dripper and counter layout identical",
      inputUrls: ['/image-gallery/flux-3.1/edit-input.jpg'],
      outputUrl: '/image-gallery/flux-3.1/edit-output.jpg',
      aspectRatio: '16:9',
      resolution: '1k',
    },
  },
  'flux-3.1-fast': {
    text: {
      mode: 'text',
      label: 'Text → Image',
      prompt: "Clean industrial product photograph of a brushed titanium pocket synthesizer on a travertine stone desk, crisp OLED display reading 'FLUX 3.1 FAST', soft diffused studio rim lighting",
      outputUrl: '/image-gallery/flux-3.1/fast-output.jpg',
      aspectRatio: '16:9',
      resolution: '1k',
    },
    edit: {
      mode: 'edit',
      label: 'Edit Image',
      prompt: "Transform the morning daylight into rainy twilight blue hour with warm glowing tungsten pendant lamps reflecting on wet window glass, and change the coffee bag label text to 'NIGHT SHIFT ESPRESSO' while keeping the pour-over dripper and counter layout identical",
      inputUrls: ['/image-gallery/flux-3.1/edit-input.jpg'],
      outputUrl: '/image-gallery/flux-3.1/edit-output.jpg',
      aspectRatio: '16:9',
      resolution: '1k',
    },
  },
};
