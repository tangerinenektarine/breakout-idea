/** A look is only colours and a few drawing choices. The rules know nothing about it. */
export interface Look {
  name: string;
  /** Page colours, set as CSS variables. */
  css: Record<'ground' | 'text' | 'soft' | 'card' | 'card-text' | 'fill' | 'can' | 'can-text' | 'boost' | 'boost-text' | 'boost-off' | 'coin' | 'coin-edge', string>;
  floors: string[];
  /** One colour per wall layer, repeating. */
  walls: string[];
  balls: string[];
  number: string;
  label: string;
  popup: string;
  /** Walls as a row of bricks that fade one by one, or as a solid bar that drains. */
  bricks: boolean;
  /** Soft light around walls and balls. */
  glow: boolean;
}

const calm: Look = {
  name: 'Calm',
  css: { ground: '#ffffff', text: '#22252e', soft: '#686d7a', card: '#f0f1f4', 'card-text': '#5c616e', fill: '#e0e2e8', can: '#22252e', 'can-text': '#ffffff', boost: '#ff5a4e', 'boost-text': '#22252e', 'boost-off': '#ffd9d5', coin: '#ffc22e', 'coin-edge': '#ffc22e' },
  floors: ['#f6f7f9'],
  walls: ['#ff5a4e', '#ff9a3d', '#ffc22e', '#3fbf8a', '#2fa8e0', '#5a6ff0', '#e668a7'],
  balls: ['#22252e'],
  number: 'rgba(34,37,46,0.07)',
  label: '#22252e',
  popup: '#22252e',
  bricks: false,
  glow: false,
};

const night: Look = {
  name: 'Night',
  css: { ground: '#0b0d1a', text: '#f1f3ff', soft: '#98a0c4', card: '#171b30', 'card-text': '#aeb5d6', fill: '#252b4a', can: '#2ee6c8', 'can-text': '#06231f', boost: '#ff4fa0', 'boost-text': '#1f0312', 'boost-off': '#4a1a38', coin: '#ffe066', 'coin-edge': '#ffe066' },
  floors: ['#0f1222'],
  walls: ['#2ee6c8', '#4f9dff', '#a06bff', '#ff4fa0', '#ff8a4f', '#ffe066'],
  balls: ['#ffffff'],
  number: 'rgba(241,243,255,0.06)',
  label: '#0b0d1a',
  popup: '#ffe066',
  bricks: false,
  glow: true,
};

const bricks: Look = {
  name: 'Bricks',
  css: { ground: '#25306b', text: '#ffffff', soft: '#b9c3f2', card: '#323f85', 'card-text': '#d5dbfa', fill: '#4353a6', can: '#ffffff', 'can-text': '#1b2250', boost: '#ffcf33', 'boost-text': '#1b2250', 'boost-off': '#6b6590', coin: '#ffcf33', 'coin-edge': '#e09a10' },
  floors: ['#1b2250', '#1a2a4f', '#25204f', '#173048'],
  walls: ['#ff5d5d', '#ff9f43', '#ffcf33', '#4ed07a', '#41b8f5', '#a47bff'],
  balls: ['#ffffff'],
  number: 'rgba(255,255,255,0.08)',
  label: '#1b2250',
  popup: '#ffffff',
  bricks: true,
  glow: false,
};

export const LOOKS = [calm, night, bricks];
