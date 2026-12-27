// The melee effects: blades, hammers, fists, claws and jaws, as SVG shapes moved
// by the browser's own animations (effects.js plays them). A builder adds its
// shapes and animations to c, and returns the ms until the blow lands.
//
// Shapes are drawn round the point of contact, x along the attack, in squares.
// A keyframe: [ms since the start, x, y, turn, size, opacity, easing to the next].
import { tones } from './kit.js';
import { brushes, pts, RAD } from './svgKit.js';

const IN = 'cubic-bezier(.48,0,.91,.42)';
const OUT = 'cubic-bezier(.10,.73,.24,1)';
const SNAP = 'cubic-bezier(.17,.84,.25,1)';
const WIND = 'cubic-bezier(.25,.1,.38,1)';

function kit(c) {
  const u = c.u;
  const t = tones(c.color, 0.6, 0.3, 0.5, 0.88);
  const co = Math.cos(c.ang * RAD);
  const si = Math.sin(c.ang * RAD);

  function point(x = 0, y = 0) {
    return { x: c.to.x + u * (x * co - y * si), y: c.to.y + u * (x * si + y * co) };
  }

  const { group, path, line, poly, oval, rect } = brushes(c);

  function motion(g, frames) {
    const start = frames[0][0];
    const duration = frames[frames.length - 1][0] - start;
    const keys = frames.map(([ms,x,y,r,s,a,e]) => {
      const k = {
        offset: (ms-start)/duration,
        transform: c.at(point(x,y),s,c.ang+r),
        opacity: a
      };
      if (e) k.easing = e;
      return k;
    });
    return c.anim(g, keys, { duration, delay:start });
  }

  function gradient(reverse = false) {
    return c.grad([
      [0,t.deep,0],
      [.32,t.dark,.26],
      [.76,t.base,.86],
      [1,t.light,1]
    ], reverse ? {x1:1,y1:0,x2:0,y2:0} : {x1:0,y1:0,x2:1,y2:0});
  }

  function glow(g, x, y, rx, ry, power = .62) {
    const fill = c.grad([
      [0,t.light,power],
      [.42,t.base,power*.68],
      [1,t.base,0]
    ]);
    oval(g,x,y,rx,ry,fill);
  }

  // A directional, asymmetric contact glint.
  // Outer silhouette and inner facet share a single animation.
  function glint(ms, size = 1, angle = 0, duration = 184, x = 0, y = 0) {
    if (!c.hit) return;
    const g = group();
    poly(g,[
      -.39,0,-.10,-.048,-.16,-.22,-.032,-.085,
      .055,-.39,.083,-.067,.40,-.11,.115,.018,
      .23,.17,.045,.087,-.025,.32,-.069,.067
    ],t.base,t.deep,.025);
    poly(g,[
      -.25,0,-.045,-.032,.03,-.24,.044,-.025,
      .27,-.065,.06,.018,.095,.093,.012,.043,
      -.018,.20,-.034,.043
    ],t.core);
    motion(g,[
      [ms,x,y,angle,size,1,OUT],
      [ms+duration*.35,x+.025,y,angle+8,size*.76,.88],
      [ms+duration,x+.04,y,angle+16,size*.12,0]
    ]);
  }

  // Each shard has authored timing and an irregular angular distribution.
  // One element per shard: no hidden group per particle.
  function debris(ms, count, reach = .75, axis = 0, spread = 160,
                  style = 'splinter', x = 0, y = 0) {
    if (!c.hit) return;
    const scatter = [.47,.08,.83,.29,.98,.61,.17,.72,.38,.91,.02,.54];
    const speeds = [1,.67,.86,.54,1.09,.74,.94,.58,.82,1.04,.69,.89];
    const lives = [310,245,390,278,430,324,365,216,405,350,286,452];
    const waits = [0,9,3,15,6,22,11,4,18,1,13,7];

    for (let i=0; i<count; i++) {
      const j = i % scatter.length;
      const a = axis + (scatter[j]-.5)*spread;
      const r = a*RAD;
      const d = reach*speeds[j];
      const dx = Math.cos(r)*d;
      const dy = Math.sin(r)*d;
      const scale = [.92,.59,1.05,.70,.82,.54,1.13,.66][i%8];
      const fill = [t.light,t.base,t.core,t.dark][i%4];
      const coords = style === 'chip'
        ? [-.08,-.035,-.02,-.078,.085,-.025,.05,.064,-.045,.052]
        : style === 'drop'
        ? [-.13,0,.01,-.04,.07,-.025,.086,.017,.03,.047]
        : [-.15,0,.018,-.032,.12,0,.012,.028];
      const n = c.el('polygon',{
        points:pts(u,...coords),
        fill,
        stroke:t.deep,
        'stroke-width':.014*u,
        'stroke-linejoin':'round'
      });
      const start = ms+waits[j];
      const life = lives[j];
      const spin = style === 'chip' ? (i%2 ? -143 : 172) : (i%2 ? -24 : 19);
      motion(n,[
        [start,x+dx*.045,y+dy*.045,a,scale*.86,1,OUT],
        [start+life*.57,x+dx*.81,y+dy*.81,a+spin*.72,scale,.86],
        [start+life,x+dx,y+dy,a+spin,scale*.22,0]
      ]);
    }
  }

  function halo(ms, radius = .65, duration = 280, strength = .72) {
    if (!c.hit) return;
    const fill = c.grad([
      [0,t.core,strength],
      [.25,t.light,strength*.88],
      [.55,t.base,strength*.52],
      [1,t.base,0]
    ]);
    c.flash(point(),radius,fill,duration,ms,.95);
  }

  // Broken radial fractures. Each branch is drawn with one compound shape.
  function cracks(ms, count = 5, length = .85, tilt = 0) {
    if (!c.hit) return;
    const angles = [-13,58,137,209,277,324];
    for (let i=0;i<count;i++) {
      const g = group();
      const d = i%2
        ? 'M0 0 L.24 -.046 L.38 .035 L.58 -.018 L.75 .043 L.96 .012 M.38 .035 L.45 .17 L.59 .21'
        : 'M0 0 L.18 .046 L.36 -.052 L.51 .026 L.76 -.082 L.94 -.052 M.51 .026 L.65 .13 L.79 .14';
      line(g,d,t.deep,.065);
      line(g,d,t.base,.031);
      const rot = tilt+angles[i];
      const s = length*[1,.79,1.08,.84,.92,.65][i];
      const start = ms+[0,12,4,23,8,16][i];
      motion(g,[
        [start,0,0,rot,.09,1,SNAP],
        [start+110,0,0,rot,s,1],
        [start+310,0,0,rot,s,.65],
        [start+570,0,0,rot,s,0]
      ]);
    }
  }

  return {
    u,t,point,group,path,line,poly,oval,rect,motion,gradient,glow,
    glint,debris,halo,cracks
  };
}

function hammerHead(k, g) {
  const {t,rect,poly,line} = k;
  rect(g,-.98,-.055,.78,.11,.03,t.dark,t.deep,.031);
  line(g,'M-.92 -.018 L-.36 -.018',t.light,.020);
  poly(g,[-.43,-.24,-.32,-.31,-.05,-.31,0,-.23,0,.23,-.05,.31,-.32,.31,-.43,.24],
    t.base,t.deep,.043);
  poly(g,[-.42,-.23,-.31,-.287,-.075,-.287,-.12,-.16,-.37,-.16],
    t.light);
  rect(g,-.10,-.27,.095,.54,.022,t.light,t.deep,.026);
  line(g,'M-.036 -.22 L-.036 .22',t.core,.029);
  poly(g,[-.33,0,-.24,-.10,-.15,0,-.24,.10],t.dark,t.deep,.022);
  line(g,'M-.29 0 L-.24 -.057 L-.19 0',t.light,.018);
}

function fist(k,g) {
  const {t,path,line,rect} = k;
  path(g,
    'M-.88 -.12 L-.47 -.15 L-.33 -.23 L-.12 -.22 Q-.01 -.19 0 -.095 L0 .09 Q0 .20 -.12 .23 L-.38 .20 L-.51 .13 L-.88 .115 Z',
    t.base,t.deep,.039);
  path(g,
    'M-.84 -.09 L-.44 -.116 L-.38 .112 L-.83 .086 Z',
    t.dark);
  rect(g,-.54,-.17,.13,.34,.038,t.light,t.deep,.027);
  line(g,'M-.49 -.13 L-.46 .13',t.dark,.022);
  path(g,
    'M-.29 -.19 L-.11 -.19 Q-.036 -.19 -.032 -.11 L-.032 .10 Q-.045 .19 -.15 .19 L-.29 .16 Z',
    t.light);
  line(g,'M-.18 -.084 L-.021 -.073 M-.19 .006 L-.022 .012 M-.18 .095 L-.036 .101',
    t.dark,.022);
  path(g,'M-.39 .068 Q-.28 -.046 -.16 -.012 Q-.087 .035 -.19 .108 L-.33 .16 Z',
    t.base,t.deep,.025);
  line(g,'M-.12 -.16 L-.055 -.139 L-.042 -.105',t.core,.026);
}

export const MELEE = {
  // A narrow crescent snaps across the token and sheds a few edge sparks.
  'slash-1': c => {
    const k = kit(c);
    const { t, group, path, line, motion, glint, debris } = k;
    const ms = 94;
    const g = group();

    path(g,
      'M-.31 -.72 Q.32 -.27 .015 .19 Q-.12 .45 -.56 .62 Q-.14 .29 -.126 .014 Q-.095 -.32 -.31 -.72 Z',
      t.base,t.deep,.032);
    path(g,
      'M-.31 -.72 Q.30 -.26 .006 .19 Q-.15 .46 -.56 .62 Q-.015 .25 -.025 -.052 Q-.021 -.36 -.31 -.72 Z',
      t.light);
    line(g,'M-.28 -.67 Q.30 -.24 -.005 .2 Q-.14 .44 -.50 .59',t.core,.029);
    line(g,'M-.42 -.47 Q-.19 -.20 -.24 .04',t.base,.022,.75);

    motion(g,[
      [0,-.64,-.28,-61,.42,0,WIND],
      [29,-.69,-.33,-54,.66,.72,IN],
      [ms,0,0,-14,1,1,OUT],
      [151,.23,.19,19,.92,.77],
      [275,.40,.39,47,.54,0]
    ]);
    glint(ms,.73,-23,148);
    debris(ms,5,.68,23,130);
    return ms;
  },

  // A sword pivots through a luminous fan, carrying its edge into a long follow-through.
  'slash-2': c => {
    const k = kit(c);
    const { t, group, path, line, poly, rect, motion, gradient, halo, glint, debris } = k;
    const ms = 143;
    const fan = group();

    path(fan,
      'M.08 0 L.28 -1.02 Q.91 -.89 1.13 -.45 Q1.23 -.24 1.19 0 L.08 0 Z',
      gradient(),t.dark,.022,.87);
    path(fan,
      'M.32 -1.02 Q1.24 -.75 1.19 0 L1.02 0 Q1.13 -.64 .32 -1.02 Z',
      t.base,t.deep,.027);
    line(fan,'M.35 -1.01 Q1.23 -.74 1.19 0',t.core,.042);
    line(fan,'M.27 -.78 Q.93 -.60 .91 -.085',t.light,.024,.85);
    line(fan,'M.40 -.68 Q.77 -.48 .77 -.29',t.base,.019,.80);

    motion(fan,[
      [24,-.83,0,-65,.45,0,IN],
      [78,-.83,0,-43,.75,.57,IN],
      [ms,-.83,0,0,1,1,OUT],
      [225,-.83,0,57,.97,.66],
      [410,-.83,0,86,.75,0]
    ]);

    const sword = group();
    rect(sword,-.23,-.044,.32,.088,.025,t.dark,t.deep,.026);
    poly(sword,[-.02,-.205,.066,-.15,.06,.15,-.02,.205,-.047,.10,-.047,-.10],
      t.light,t.deep,.028);
    poly(sword,[.04,-.083,.89,-.062,1.19,0,.89,.062,.04,.083],
      t.base,t.deep,.035);
    poly(sword,[.07,-.055,.88,-.036,1.16,0,.07,.006],t.core);
    line(sword,'M.13 .045 L.88 .037 L1.15 0',t.light,.022);

    motion(sword,[
      [0,-.83,0,-82,.68,0,WIND],
      [40,-.83,0,-96,.90,.96,IN],
      [ms,-.83,0,0,1,1,OUT],
      [230,-.83,0,65,.97,.92],
      [363,-.83,0,91,.64,0]
    ]);

    halo(ms,.86,275);
    glint(ms,1.23,32,205);
    debris(ms,9,1.05,43,180);
    return ms;
  },

  // An oversized greatsword falls through a heavy wedge of light and splits the ground.
  'cleave-2': c => {
    const k = kit(c);
    const { t, group, path, line, poly, rect, motion, gradient, halo, glint, debris, cracks } = k;
    const ms = 150;

    const wake = group();
    path(wake,
      'M-1.08 -.93 L-.25 -.98 Q.38 -.60 .16 .14 L-.73 .28 Q-.30 -.46 -1.08 -.93 Z',
      gradient(),t.dark,.025);
    path(wake,
      'M-.68 -1.02 Q.27 -.71 .18 .12 L.035 .15 Q.13 -.65 -.68 -1.02 Z',
      t.base,t.deep,.032);
    line(wake,'M-.66 -1.01 Q.25 -.68 .17 .12',t.light,.052);
    line(wake,'M-.72 -.82 Q-.14 -.55 -.11 -.05',t.core,.024,.75);

    motion(wake,[
      [26,-.52,-.52,-55,.47,0,IN],
      [97,-.41,-.40,-31,.81,.77,IN],
      [ms,0,0,0,1,1,OUT],
      [ms+107,.12,.33,18,1.03,.71],
      [ms+330,.32,.54,29,.75,0]
    ]);

    const g = group();
    rect(g,-1.29,-.058,.41,.116,.035,t.dark,t.deep,.037);
    poly(g,[-.99,-.30,-.88,-.24,-.84,-.09,-.84,.09,-.88,.24,-.99,.30,-.94,0],
      t.light,t.deep,.035);
    poly(g,[-.87,-.16,-.22,-.15,.14,-.09,.31,0,.13,.10,-.20,.15,-.87,.16],
      t.base,t.deep,.049);
    poly(g,[-.83,-.12,-.21,-.115,.28,0,-.83,0],t.light);
    poly(g,[-.83,.10,-.20,.10,.27,0,-.23,.148,-.83,.151],t.core);
    line(g,'M-.76 0 L.135 0',t.dark,.033);
    poly(g,[-.72,0,-.62,-.045,-.52,0,-.62,.045],t.core);

    motion(g,[
      [0,-.67,-.55,-58,.67,0,WIND],
      [52,-.76,-.78,-76,.91,.98,IN],
      [ms,-.29,0,0,1.10,1,OUT],
      [ms+49,-.22,.10,9,1.04,1],
      [ms+119,-.235,.075,6,1.03,.94],
      [ms+348,-.40,.27,22,.76,0]
    ]);

    halo(ms,1.09,340,.84);
    glint(ms,1.44,31,218);
    cracks(ms,4,1.02,8);
    debris(ms,10,1.16,22,221,'chip');
    return ms;
  },

  // A hooked axe bites past the target, then hauls a curved gouge back toward the wielder.
  'cleave-3': c => {
    const k = kit(c);
    const { t, group, path, line, rect, motion, glint, debris } = k;
    const ms = 132;
    const g = group();

    rect(g,-1.01,-.047,.88,.094,.03,t.dark,t.deep,.03);
    line(g,'M-.93 -.014 L-.23 -.014',t.light,.023);
    path(g,
      'M-.28 -.15 Q.10 -.42 .32 -.18 Q.52 .08 .30 .39 Q.16 .55 -.17 .54 Q.13 .37 .09 .18 Q.06 .04 -.26 .13 Z',
      t.base,t.deep,.041);
    path(g,
      'M.10 -.32 Q.48 -.24 .39 .18 Q.30 .48 -.17 .54 Q.20 .39 .24 .16 Q.31 -.12 .10 -.32 Z',
      t.light);
    line(g,'M.29 -.21 Q.50 .04 .28 .36 Q.14 .51 -.14 .53',t.core,.036);
    line(g,'M-.23 -.11 Q.02 -.22 .13 -.16',t.dark,.045);

    motion(g,[
      [0,-.64,.43,39,.53,0,WIND],
      [37,-.75,.51,53,.78,.96,IN],
      [ms,-.38,0,-12,1,1,SNAP],
      [ms+59,.025,-.13,-29,1.04,1,WIND],
      [ms+145,-.28,-.31,-61,.98,.90,IN],
      [ms+285,-.87,-.15,-119,.62,0]
    ]);

    if (c.hit) {
      const gouge = group();
      path(gouge,
        'M.31 -.37 Q.65 .10 .15 .45 Q-.24 .68 -.72 .27 Q-.08 .49 .20 .16 Q.39 -.03 .31 -.37 Z',
        t.dark,t.deep,.035);
      line(gouge,'M.31 -.35 Q.65 .10 .15 .45 Q-.24 .68 -.72 .27',t.base,.061);
      line(gouge,'M.34 -.26 Q.51 .12 .11 .39 Q-.20 .55 -.57 .33',t.light,.022);
      motion(gouge,[
        [ms,0,0,-18,.16,.95,SNAP],
        [ms+86,.05,0,0,.89,1,OUT],
        [ms+210,-.15,-.08,28,1,.85],
        [ms+490,-.42,-.17,48,.80,0]
      ]);
    }
    glint(ms,.93,-22,166);
    debris(ms+35,7,.89,157,110,'chip',.08,0);
    return ms;
  },

  // A slender rapier darts straight in, catches the light and retracts.
  'pierce-1': c => {
    const k = kit(c);
    const { t, group, poly, line, path, motion, glint, debris } = k;
    const ms = 83;
    const g = group();

    poly(g,[-1.08,-.055,-.21,-.039,0,0,-.21,.039,-1.08,.055],
      t.base,t.deep,.028);
    poly(g,[-1.04,-.029,-.20,-.020,0,0,-1.04,.002],t.core);
    path(g,'M-1.00 -.16 Q-.87 -.07 -.97 0 Q-.87 .07 -1.00 .16 L-1.08 .11 L-1.08 -.11 Z',
      t.light,t.deep,.022);
    line(g,'M-1.08 0 L-1.32 0',t.dark,.075);
    line(g,'M-.92 -.115 L-.36 -.072',t.base,.021,.82);
    line(g,'M-1.15 .13 L-.58 .10',t.light,.016,.67);

    motion(g,[
      [0,-.44,0,0,.72,0,WIND],
      [24,-.57,0,0,.82,.90,IN],
      [ms,0,0,0,1,1,SNAP],
      [ms+35,.17,0,0,1,1],
      [ms+80,.12,0,0,.96,.87,IN],
      [ms+180,-.68,0,0,.60,0]
    ]);

    glint(ms,.69,0,140);
    debris(ms,4,.59,0,86);
    return ms;
  },

  // A long faceted spear punches through nested pressure rings and bursts out the far side.
  'pierce-2': c => {
    const k = kit(c);
    const { t, group, poly, line, oval, motion, gradient, halo, glint, debris } = k;
    const ms = 137;
    const wake = group();

    poly(wake,[-1.73,-.23,-.27,-.051,0,0,-.27,.051,-1.73,.23],
      gradient());
    line(wake,'M-1.52 -.21 L-.28 -.075',t.base,.033);
    line(wake,'M-1.27 .19 L-.38 .07',t.light,.027);
    motion(wake,[
      [23,-.72,0,0,.47,0,IN],
      [ms,-.02,0,0,1,1,OUT],
      [ms+116,.43,0,0,.79,.53],
      [ms+249,.74,0,0,.33,0]
    ]);

    const g = group();
    line(g,'M-1.63 0 L-.44 0',t.deep,.144);
    line(g,'M-1.62 0 L-.44 0',t.dark,.093);
    line(g,'M-1.59 -.023 L-.48 -.023',t.light,.022);
    poly(g,[-.72,-.10,-.46,-.18,-.56,-.058,0,0,-.56,.058,-.46,.18,-.72,.10],
      t.dark,t.deep,.032);
    poly(g,[-.64,0,-.44,-.13,0,0,-.44,.13],t.base,t.deep,.033);
    poly(g,[-.60,0,-.44,-.105,0,0],t.light);
    poly(g,[-.55,0,-.39,-.035,0,0,-.39,.026],t.core);

    motion(g,[
      [0,-.69,0,0,.78,0,WIND],
      [48,-.88,0,0,.90,1,IN],
      [ms,0,0,0,1.09,1,OUT],
      [ms+68,.49,0,0,1.02,1],
      [ms+152,.40,0,0,1,.86,IN],
      [ms+315,-.74,0,0,.61,0]
    ]);

    // Pressure collars belong to the incoming shaft, not the impact.
    for (let i=0;i<2;i++) {
      const collar = group();
      oval(collar,0,0,.075,.26,'none',t.deep,.050);
      oval(collar,0,0,.075,.26,'none',i?t.light:t.base,.026);
      const start = 49+i*28;
      motion(collar,[
        [start,-.81+i*.22,0,0,.15,0,OUT],
        [start+42,-.54+i*.18,0,0,.74,.91],
        [start+134,-.49+i*.18,0,0,1.31,.53],
        [start+255,-.57+i*.18,0,0,1.65,0]
      ]);
    }

    halo(ms,.72,250);
    glint(ms,1.13,0,186);
    debris(ms,9,1.11,0,117);
    return ms;
  },

  // A slim needle thrusts through a tiny eye, pulling a looping filament taut behind it.
  'pierce-3': c => {
    const k = kit(c);
    const { t, group, path, line, oval, poly, motion, glint, debris } = k;
    const ms = 116;

    const thread = group();
    const d = 'M-1.38 .22 C-.96 .59 -.49 -.66 -.87 -.35 C-1.27 -.03 -.62 .19 -.32 .035 L0 0';
    line(thread,d,t.deep,.061);
    line(thread,d,t.base,.035);
    line(thread,d,t.light,.012);
    motion(thread,[
      [3,-.59,.05,-12,.36,0,WIND],
      [43,-.56,0,-8,.79,.93,IN],
      [ms,0,0,0,1,1,OUT],
      [ms+97,.39,0,7,.86,.86],
      [ms+258,.56,0,3,.41,0]
    ]);

    const needle = group();
    poly(needle,[-.79,-.053,-.17,-.029,0,0,-.17,.029,-.79,.053,-.89,0],
      t.light,t.deep,.026);
    oval(needle,-.74,0,.064,.022,t.dark);
    line(needle,'M-.62 -.014 L-.12 -.008',t.core,.021);

    motion(needle,[
      [0,-.64,-.08,-9,.60,0,WIND],
      [36,-.75,.03,4,.89,1,IN],
      [ms,0,0,0,1,1,OUT],
      [ms+66,.58,0,0,.94,1],
      [ms+181,.91,0,0,.61,0]
    ]);

    if (c.hit) {
      const eye = group();
      path(eye,'M0 -.33 Q.24 0 0 .33 Q-.24 0 0 -.33 Z',
        'none',t.deep,.069);
      path(eye,'M0 -.33 Q.24 0 0 .33 Q-.24 0 0 -.33 Z',
        'none',t.base,.039);
      line(eye,'M0 -.31 Q.20 0 0 .30',t.core,.019);

      motion(eye,[
        [ms,0,0,0,.19,1,SNAP],
        [ms+61,0,0,0,1.12,1],
        [ms+153,.02,0,23,.75,.86],
        [ms+308,.05,0,78,.08,0]
      ]);

      const taut = group();
      poly(taut,[-.99,0,-.06,-.028,.84,0,-.06,.028],t.light,t.deep,.018);
      motion(taut,[
        [ms+59,0,0,0,.34,.14,OUT],
        [ms+114,0,0,0,1,.96],
        [ms+274,.16,0,0,.47,0]
      ]);
    }

    glint(ms,.65,0,150);
    debris(ms,4,.63,0,61);
    return ms;
  },

  // A compact hammer plants its flat face on the target and rebounds through a pressure ring.
  'smash-1': c => {
    const k = kit(c);
    const { t, group, line, motion, point, glint, debris } = k;
    const ms = 118;
    const g = group();
    line(g,'M-.89 -.19 L-.48 -.15',t.base,.033,.77);
    line(g,'M-.76 .21 L-.42 .17',t.light,.025,.70);
    hammerHead(k,g);

    motion(g,[
      [0,-.47,-.16,-18,.68,0,WIND],
      [38,-.62,-.22,-25,.84,.98,IN],
      [ms,0,0,0,1,1,SNAP],
      [ms+40,-.025,0,0,.94,1,OUT],
      [ms+131,-.35,-.12,-16,.86,.80],
      [ms+259,-.56,-.22,-29,.56,0]
    ]);

    if (c.hit) {
      c.ring(point(),.64,t.deep,250,ms,.046);
      c.ring(point(),.64,t.light,250,ms,.023);
    }
    glint(ms,.85,8,167);
    debris(ms,6,.74,0,234,'chip');
    return ms;
  },

  // A massive maul crashes down, sending branching fractures and chunks outward.
  'smash-2': c => {
    const k = kit(c);
    const { t, group, path, line, motion, gradient, point, halo, glint, debris, cracks } = k;
    const ms = 150;
    const trail = group();
    path(trail,
      'M-1.26 -.72 Q-.21 -.82 .04 -.30 L.03 .31 Q-.37 -.21 -1.26 -.72 Z',
      gradient());
    line(trail,'M-1.19 -.76 Q-.48 -.76 -.04 -.31',t.base,.052);
    line(trail,'M-1.04 -.59 Q-.40 -.60 -.08 -.19',t.light,.027);
    motion(trail,[
      [35,-.63,-.34,-25,.58,0,IN],
      [ms,0,0,0,1.12,1,OUT],
      [ms+129,.09,.13,12,.75,.48],
      [ms+255,.10,.19,20,.42,0]
    ]);

    const g = group();
    hammerHead(k,g);
    line(g,'M-.41 -.23 L-.18 -.23',t.core,.025);
    line(g,'M-.41 .23 L-.18 .23',t.dark,.027);

    motion(g,[
      [0,-.64,-.42,-33,.57,0,WIND],
      [48,-.76,-.61,-47,1.07,.97,IN],
      [ms,0,0,0,1.43,1,SNAP],
      [ms+42,-.018,.025,2,1.27,1],
      [ms+110,-.045,.016,1,1.30,.99,OUT],
      [ms+243,-.28,-.13,-13,1.08,.73],
      [ms+387,-.52,-.26,-25,.69,0]
    ]);

    if (c.hit) {
      c.ring(point(),1.12,t.dark,390,ms,.064);
      c.ring(point(),1.10,t.light,372,ms,.025);
    }
    halo(ms,1.15,341,.86);
    glint(ms,1.33,15,219);
    cracks(ms,6,1.09,3);
    debris(ms,11,1.21,6,332,'chip');
    return ms;
  },

  // A round mace compresses against the target, recoils and leaves wobbling resonance hoops.
  'smash-3': c => {
    const k = kit(c);
    const { t, group, oval, poly, line, rect, motion, glint, debris } = k;
    const ms = 129;
    const g = group();

    rect(g,-1.02,-.048,.68,.096,.035,t.dark,t.deep,.033);
    line(g,'M-.95 -.015 L-.48 -.015',t.light,.019);

    for (let i=0;i<6;i++) {
      const a = i*Math.PI/3;
      const x = -.31+Math.cos(a)*.25;
      const y = Math.sin(a)*.25;
      const nx = Math.cos(a), ny = Math.sin(a);
      poly(g,[
        x-ny*.072,y+nx*.072,
        x+nx*.105,y+ny*.105,
        x+ny*.072,y-nx*.072
      ],t.light,t.deep,.025);
    }
    oval(g,-.31,0,.28,.28,t.base,t.deep,.042);
    oval(g,-.31,0,.19,.19,t.dark,t.light,.032);
    oval(g,-.31,0,.088,.088,t.light,t.deep,.026);
    line(g,'M-.44 -.13 Q-.30 -.22 -.17 -.12',t.core,.03);

    motion(g,[
      [0,-.51,.24,24,.62,0,WIND],
      [45,-.65,.36,36,.89,.98,IN],
      [ms,-.043,0,0,1,1,SNAP],
      [ms+43,-.055,0,0,.89,1,OUT],
      [ms+154,-.53,-.27,-42,.91,.88],
      [ms+284,-.77,-.13,-68,.55,0]
    ]);

    if (c.hit) {
      for (let i=0;i<3;i++) {
        const hoop = group();
        oval(hoop,0,0,.19,.48,'none',t.deep,.058);
        oval(hoop,0,0,.19,.48,'none',i===1?t.light:t.base,.031);
        const start = ms+[0,64,137][i];
        const s = [1,1.16,.87][i];
        const sign = i%2 ? -1 : 1;
        motion(hoop,[
          [start,0,0,-13*sign,.16,.84,OUT],
          [start+76,.09+i*.08,0,14*sign,s,.91,WIND],
          [start+165,.18+i*.09,0,-10*sign,s*.89,.68],
          [start+294,.28+i*.10,0,7*sign,s*1.15,.42],
          [start+438,.35+i*.12,0,0,s*1.32,0]
        ]);
      }
    }

    glint(ms,.92,-18,167);
    debris(ms,6,.77,0,245,'chip');
    return ms;
  },

  // A wrapped fist shoots forward, flattens into a compact pop and immediately springs back.
  'punch-1': c => {
    const k = kit(c);
    const { t, group, line, motion, glint, debris } = k;
    const ms = 79;
    const g = group();
    line(g,'M-1.08 -.18 L-.58 -.19',t.base,.027);
    line(g,'M-.95 .18 L-.49 .19',t.light,.021);
    fist(k,g);
    motion(g,[
      [0,-.32,0,0,.67,0,WIND],
      [21,-.45,0,0,.81,.96,IN],
      [ms,0,0,0,1,1,SNAP],
      [ms+27,-.018,0,0,.91,1,IN],
      [ms+118,-.56,0,0,.69,.52],
      [ms+178,-.79,0,0,.43,0]
    ]);
    glint(ms,.83,0,147);
    debris(ms,5,.57,0,145,'splinter');
    return ms;
  },

  // A rolling uppercut leaves a four-knuckle impression that expands into a punch-shaped seal.
  'punch-3': c => {
    const k = kit(c);
    const { t, group, path, line, oval, motion, glint, debris } = k;
    const ms = 112;
    const g = group();
    path(g,'M-.92 .27 Q-.41 .53 -.08 .08 L-.18 -.07 Q-.41 .27 -.92 .27 Z',
      t.base,null,0,.54);
    fist(k,g);

    motion(g,[
      [0,-.51,.37,33,.58,0,WIND],
      [34,-.61,.49,49,.78,.92,IN],
      [ms,0,0,-17,1.02,1,SNAP],
      [ms+63,.07,-.21,-47,.91,.89],
      [ms+197,-.19,-.54,-87,.50,0]
    ]);

    if (c.hit) {
      const stamp = group();
      path(stamp,
        'M-.26 -.25 Q-.11 -.34 .05 -.24 L.18 -.16 L.24 .14 Q.16 .30 -.10 .28 L-.27 .11 Z',
        t.dark,t.deep,.036,.82);
      path(stamp,
        'M-.25 -.07 Q-.34 .10 -.13 .21 L-.02 .10 Q-.12 -.02 -.25 -.07 Z',
        t.base,t.light,.025);

      const ys = [-.245,-.085,.082,.229];
      const xs = [.045,.12,.11,.043];
      for (let i=0;i<4;i++) {
        oval(stamp,xs[i],ys[i],.105,.075,t.base,t.deep,.027);
        oval(stamp,xs[i]+.012,ys[i]-.013,.058,.031,t.light);
      }
      line(stamp,'M-.19 -.22 Q-.03 -.30 .04 -.20',t.core,.023);

      motion(stamp,[
        [ms,0,0,-31,.41,1,SNAP],
        [ms+69,.03,-.035,-13,1.24,1],
        [ms+181,.08,-.08,0,1.11,.87,OUT],
        [ms+422,.17,-.18,18,1.48,0]
      ]);

      for (const s of [-1,1]) {
        const arc = group();
        line(arc,`M-.24 ${.41*s} Q.16 ${.58*s} .37 ${.30*s}`,t.deep,.059);
        line(arc,`M-.24 ${.41*s} Q.16 ${.58*s} .37 ${.30*s}`,t.light,.029);
        motion(arc,[
          [ms+22,0,0,-16,.33,.88,OUT],
          [ms+131,.05,-.04,0,1,.79],
          [ms+341,.10,-.09,13,1.35,0]
        ]);
      }
    }

    glint(ms,.74,-23,133);
    debris(ms,5,.72,-38,150);
    return ms;
  },

  // Three narrow claws rake together, leaving uneven parallel scores that fade from the tail.
  'claws-1': c => {
    const k = kit(c);
    const { t, group, path, line, motion, glint, debris } = k;
    const ms = 103;
    const g = group();
    const tracks = [-.21,0,.21];

    for (let i=0;i<3;i++) {
      const y = tracks[i];
      const end = [0,.035,-.015][i];
      const length = [.71,.87,.68][i];
      path(g,
        `M${-length} ${y+.14} Q-.31 ${y-.082} ${end} ${y}
         Q-.19 ${y+.032} -.35 ${y+.083} Z`,
        t.base,t.deep,.029);
      line(g,
        `M${-length+.07} ${y+.107} Q-.30 ${y-.049} ${end} ${y}`,
        t.core,.021);
    }

    motion(g,[
      [0,-.59,-.24,-19,.58,0,WIND],
      [31,-.69,-.28,-23,.73,.94,IN],
      [ms,0,0,12,1,1,OUT],
      [ms+83,.42,.18,22,.99,.87],
      [ms+252,.67,.29,32,.65,0]
    ]);

    if (c.hit) {
      const marks = group();
      for (let i=0;i<3;i++) {
        const y = tracks[i];
        const d = `M-.39 ${y-.045} Q-.02 ${y+.005} .39 ${y+.02}`;
        line(marks,d,t.deep,.066);
        line(marks,d,t.base,.035);
        line(marks,d,t.light,.012);
      }
      motion(marks,[
        [ms,0,0,21,.37,.90,SNAP],
        [ms+87,.025,0,21,1,1],
        [ms+208,.025,0,21,1,.66],
        [ms+420,.04,0,21,.93,0]
      ]);
    }

    glint(ms,.58,16,125);
    debris(ms,4,.60,22,110,'drop');
    return ms;
  },

  // Three long hooked talons fan apart, converge on contact and tear through the far side.
  'claws-2': c => {
    const k = kit(c);
    const { t, group, path, line, motion, gradient, halo, glint, debris } = k;
    const ms = 144;
    const fill = gradient();

    for (let i=0;i<3;i++) {
      const j = i-1;
      const g = group();

      path(g,
        'M-1.00 -.36 Q-.35 -.47 -.05 -.11 L0 0 Q-.39 -.20 -1.02 -.15 Z',
        fill);
      path(g,
        'M-.78 -.22 Q-.41 -.34 -.12 -.15 Q-.015 -.09 0 0 Q-.21 -.09 -.48 -.065 Q-.65 -.08 -.78 -.22 Z',
        t.base,t.deep,.037);
      path(g,
        'M-.69 -.21 Q-.33 -.34 -.065 -.09 L0 0 Q-.35 -.20 -.69 -.21 Z',
        t.light);
      line(g,'M-.61 -.208 Q-.28 -.25 -.014 -.016',t.core,.027);
      line(g,'M-.96 -.315 Q-.60 -.41 -.33 -.29',t.base,.025,.85);

      motion(g,[
        [0,-.60,.35*j,-15+j*26,.48,0,WIND],
        [48,-.79,.48*j,-24+j*29,.88,.96,IN],
        [ms,0,.19*j,8+j*7,1.13,1,OUT],
        [ms+87,.43,.22*j+.13,23+j*12,1.05,.91],
        [ms+284,.75,.38*j+.25,44+j*16,.65,0]
      ]);
    }

    if (c.hit) {
      for (let i=0;i<3;i++) {
        const mark = group();
        const j = i-1;
        path(mark,
          'M-.56 -.10 Q-.18 -.23 .55 .04 Q.16 -.02 -.16 .078 Z',
          t.dark,t.deep,.036);
        line(mark,'M-.51 -.09 Q-.11 -.19 .50 .03',t.base,.046);
        line(mark,'M-.31 -.12 Q.03 -.12 .38 .012',t.light,.020);
        motion(mark,[
          [ms,0,.17*j,15+j*5,.16,1,SNAP],
          [ms+100,.035,.20*j,15+j*6,1,1],
          [ms+266,.07,.21*j,15+j*6,1,.78],
          [ms+565,.11,.245*j,15+j*6,.86,0]
        ]);
      }
    }

    halo(ms,.72,221,.64);
    glint(ms,.83,27,143);
    debris(ms,8,.94,24,146,'drop');
    return ms;
  },

  // A pair of hinged predator jaws opens wide, bites down and gives a short ripping tug.
  'bite-2': c => {
    const k = kit(c);
    const { t, group, path, line, poly, motion, halo, glint, debris } = k;
    const ms = 147;

    for (const s of [-1,1]) {
      const g = group();

      // Hinge at local origin, just to the attacker's side of the token.
      path(g,
        `M0 0 Q.17 ${s*.42} .66 ${s*.45}
         Q1.06 ${s*.41} 1.23 ${s*.13}
         Q1.14 ${s*.04} .98 ${s*.085}
         Q.49 ${s*.20} .13 ${s*.036} Z`,
        t.base,t.deep,.046);
      path(g,
        `M.08 ${s*.09} Q.30 ${s*.41} .68 ${s*.395}
         Q.97 ${s*.37} 1.17 ${s*.14}
         Q.91 ${s*.29} .57 ${s*.27} Z`,
        t.light);
      line(g,`M.18 ${s*.21} Q.66 ${s*.54} 1.12 ${s*.18}`,
        t.core,.031);

      const teeth = [.30,.48,.66,.84,1.035];
      teeth.forEach((x,i) => {
        const fang = i===1 || i===4;
        const h = fang ? -.145 : -.026;
        const root = [.14,.19,.20,.165,.115][i];
        poly(g,[
          x-.079,s*root,
          x+.077,s*(root-.025),
          x+(fang?-.036:.012),s*h
        ],t.light,t.deep,.029);
        if (fang) {
          poly(g,[
            x+.004,s*(root-.046),
            x+.043,s*(root-.044),
            x-.031,s*(h+.024)
          ],t.core);
        }
      });

      motion(g,[
        [0,-.99,0,13*s,.53,0,WIND],
        [48,-.88,0,34*s,.89,.94,WIND],
        [78,-.74,0,40*s,1.04,1,IN],
        [ms,-.62,.067*s,0,1.09,1,SNAP],
        [ms+57,-.64,.060*s,-2*s,1.03,1,IN],
        [ms+145,-.84,.063*s,-6+2*s,1,.98,OUT],
        [ms+240,-.92,.14*s,-10+13*s,.90,.72],
        [ms+391,-1.06,.25*s,-14+29*s,.62,0]
      ]);
    }

    halo(ms,.80,226,.73);
    glint(ms,1.04,3,176);
    debris(ms,8,.91,2,268,'drop');
    return ms;
  },
};
