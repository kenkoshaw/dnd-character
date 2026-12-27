// The ranged effects: shots, throws, the whip and gusts of wind, as SVG shapes
// moved by the browser's own animations (effects.js plays them). A builder adds
// its shapes and animations to c, and returns the ms until the blow lands.
//
// Shapes are drawn with their tip at 0,0, x along the shot, in squares. The
// token holding the weapon is the origin; motion() can count from the target instead.
import { clamp, TAU, tones } from './kit.js';
import { brushes, pts, RAD } from './svgKit.js';

const { PI } = Math;
const OUT = 'cubic-bezier(.10,.72,.22,1)';
const SNAP = 'cubic-bezier(.12,.88,.24,1)';
const IN = 'cubic-bezier(.52,0,.88,.41)';
const WIND = 'cubic-bezier(.25,.08,.38,1)';

function kit(c) {
  const u = c.u;
  const t = tones(c.color, 0.6, 0.3, 0.5, 0.88);
  const d = c.dist/u;
  const co = Math.cos(c.ang*RAD);
  const si = Math.sin(c.ang*RAD);

  const { group, path, line, poly, oval, rect } = brushes(c);

  function world(x,y) {
    return {
      x:c.from.x+(x*co-y*si)*u,
      y:c.from.y+(x*si+y*co)*u
    };
  }

  // Frames: [absolute ms, local x, local y, angle, scale, opacity, ease].
  // The final frame of every authored animation has zero opacity.
  function motion(node,frames,origin='target') {
    const start=frames[0][0];
    const duration=frames[frames.length-1][0]-start;
    const keys=frames.map(([time,x,y,r,s,a,e])=>{
      const p=origin==='target' ? world(d+x,y) : world(x,y);
      const frame={
        offset:(time-start)/duration,
        transform:c.at(p,s,c.ang+r),
        opacity:a
      };
      if (e) frame.easing=e;
      return frame;
    });
    return c.anim(node,keys,{duration,delay:start});
  }

  function tailFill(strength=1) {
    return c.grad([
      [0,t.deep,0],
      [.35,t.dark,.23*strength],
      [.75,t.base,.76*strength],
      [1,t.light,strength]
    ],{x1:0,y1:0,x2:1,y2:0});
  }

  // A flight always includes the wind-up inside the returned budget.
  function time(cps,wind=35,minFlight=140,extra=0,max=900) {
    return Math.round(clamp(
      Math.max(minFlight,clamp(c.dist/c.cell/cps*1000,140,900))+wind+extra,
      wind+minFlight,max
    ));
  }

  // A sampled trajectory evaluated entirely before playback.
  // No per-frame callbacks, timers or DOM geometry reads.
  //
  // The point at progress 1 is exactly the actual contact position.
  // Custom progress functions preserve contact time.
  function trajectory({
    arc=0,lob=0,wave=0,cycles=1,
    progress=null,custom=null
  }={}) {
    const lateral=clamp(d/1.7,0,1);

    function spot(q) {
      const z=progress ? progress(q) : q;
      if (q<=0) return world(0,0);
      if (q>=1) return world(d,0);
      let x=d*z;
      const bow=Math.sin(PI*z);
      let y=lateral*(
        arc*bow+
        wave*Math.sin(TAU*cycles*z)*bow
      );

      if (custom) {
        const change=custom(z,lateral);
        x+=change.x || 0;
        y+=change.y || 0;
      }
      const p=world(x,y);
      p.y-=lob*u*bow*lateral;
      return p;
    }

    function facing(q) {
      const a=spot(Math.max(0,q-.002));
      const b=spot(Math.min(1,q+.002));
      const dx=b.x-a.x,dy=b.y-a.y;
      return Math.hypot(dx,dy)>.00001
        ? Math.atan2(dy,dx)/RAD
        : c.ang;
    }

    return {spot,facing};
  }

  // Projectile groups may carry a static trail, a rotating weapon,
  // secondary afterimages, or an articulated front.
  //
  // Frames explicitly include impact, so contact does not depend on
  // a final opacity interpolation or an early .995 arrival.
  function travel(node,route,ms,{
    wind=35,steps=24,spin=0,turn=null,
    scale=null,alpha=1,fade=105,
    face=true,rotation=0,lag=0,
    carry=.06,embed=false,recoil=0,
    preScale=.58,followScale=.78
  }={}) {
    const alphaAt=q=>typeof alpha==='function' ? alpha(q) : alpha;
    const duration=ms-wind;
    const keys=[];
    const end=ms+fade+lag;
    const start=lag;
    let previous=c.ang;
    let lastRotation=c.ang;

    function key(time,p,r,s,opacity,easing) {
      const frame={
        offset:clamp((time-start)/(end-start),0,1),
        transform:c.at(p,s,r),
        opacity
      };
      if (easing) frame.easing=easing;
      keys.push(frame);
    }

    let startAngle=face?route.facing(0):c.ang;
    while (startAngle-previous>180) startAngle-=360;
    while (startAngle-previous<-180) startAngle+=360;
    previous=startAngle;
    startAngle+=rotation+(turn?turn(0):0);

    if (wind>0) {
      const startP=route.spot(0);
      const back={
        x:startP.x-Math.cos(c.ang*RAD)*.12*u,
        y:startP.y-Math.sin(c.ang*RAD)*.12*u
      };
      key(start,back,startAngle,preScale,0,WIND);
      key(start+wind*.72,back,startAngle,preScale*1.18,alphaAt(0)*.81,IN);
    }

    for (let i=0;i<=steps;i++) {
      const q=i/steps;
      const p=route.spot(q);
      let a=face?route.facing(q):c.ang;
      while (a-previous>180) a-=360;
      while (a-previous<-180) a+=360;
      previous=a;
      const r=a+rotation+(turn?turn(q):spin*360*q);
      lastRotation=r;
      const s=scale?scale(q):1;
      key(start+wind+duration*q,p,r,s,alphaAt(q));
    }

    const contact=route.spot(1);
    const lastScale=scale?scale(1):1;
    const lastAlpha=alphaAt(1);
    const arrival=ms+lag;
    const tangent=route.facing(1)*RAD;

    const remaining=c.hit?carry:Math.max(.78,carry);
    const advance=(x,y=0)=>({
      x:contact.x+(Math.cos(tangent)*x-Math.sin(tangent)*y)*u,
      y:contact.y+(Math.sin(tangent)*x+Math.cos(tangent)*y)*u
    });

    if (c.hit && embed) {
      key(arrival+fade*.16,advance(remaining),lastRotation,
        lastScale*.98,lastAlpha,SNAP);
      key(arrival+fade*.44,advance(remaining*.72),lastRotation+recoil,
        lastScale*.97,lastAlpha*.90,OUT);
      key(end,advance(remaining*.65),lastRotation,
        lastScale*followScale,0);
    } else {
      key(arrival+fade*.31,advance(remaining*.44),
        lastRotation+(c.hit?recoil:spin*35),
        lastScale*.94,lastAlpha*.72,OUT);
      key(end,advance(remaining),
        lastRotation+(c.hit?recoil*1.4:spin*78),
        lastScale*followScale,0);
    }

    return c.anim(node,keys,{duration:end-start,delay:start});
  }

  // A launch cue is local to the attacking token, not the destination.
  function launch(wind=42,style='bow',size=1) {
    const g=group();
    if (style==='bow') {
      line(g,'M-.17 -.35 Q.16 0 -.17 .35',t.deep,.067);
      line(g,'M-.17 -.35 Q.16 0 -.17 .35',t.base,.038);
      line(g,'M-.17 -.35 L-.34 0 L-.17 .35',t.light,.022);
    } else if (style==='rail') {
      poly(g,[-.29,-.09,.10,-.055,-.012,-.21,.28,0,-.012,.21,.10,.055,-.29,.09],
        t.base,t.deep,.027);
      poly(g,[-.18,-.032,.056,-.021,.20,0,.056,.021,-.18,.032],t.core);
    } else if (style==='sling') {
      line(g,'M-.31 .09 C-.55 -.36 .16 -.43 .25 -.07 C.32 .16 .09 .24 -.05 .12',
        t.deep,.056);
      line(g,'M-.31 .09 C-.55 -.36 .16 -.43 .25 -.07 C.32 .16 .09 .24 -.05 .12',
        t.base,.031);
      line(g,'M-.26 .06 Q-.13 -.17 .20 -.09',t.light,.019);
    } else {
      line(g,'M-.33 .23 Q-.09 .42 .18 .18',t.base,.049);
      line(g,'M-.27 .17 Q-.09 .30 .11 .14',t.light,.023);
    }

    motion(g,[
      [0,-.11,0,-13,.36*size,0,WIND],
      [wind*.76,-.06,0,-5,.91*size,.91,IN],
      [wind+.01,.012,0,0,size,1,OUT],
      [wind+90,.09,0,8,1.17*size,.42],
      [wind+177,.15,0,14,1.28*size,0]
    ],'from');
  }

  function glint(ms,size=1,angle=0,duration=171,x=0,y=0) {
    if (!c.hit) return;
    const g=group();
    poly(g,[
      -.36,0,-.09,-.046,-.16,-.23,-.018,-.091,
      .076,-.33,.081,-.057,.41,-.087,.111,.013,
      .25,.17,.044,.077,-.021,.32,-.073,.058
    ],t.base,t.deep,.027);
    poly(g,[
      -.22,0,-.042,-.027,.048,-.20,.041,-.023,
      .28,-.047,.062,.012,.11,.083,.006,.043,
      -.012,.18,-.031,.033
    ],t.core);
    motion(g,[
      [ms,x,y,angle,size,1,OUT],
      [ms+duration*.35,x+.025,y,angle+8,size*.70,.85],
      [ms+duration,x+.055,y,angle+17,size*.12,0]
    ]);
  }

  function halo(ms,radius=.70,duration=247,strength=.74) {
    if (!c.hit) return;
    const fill=c.grad([
      [0,t.core,strength],
      [.25,t.light,strength*.87],
      [.56,t.base,strength*.52],
      [1,t.base,0]
    ]);
    c.flash(c.to,radius,fill,duration,ms,.96);
  }

  function debris(ms,count,reach=.78,axis=0,spread=160,
                  style='splinter',x=0,y=0) {
    if (!c.hit) return;

    const scatter=[.49,.07,.84,.29,.98,.61,.17,.72,.38,.91,.02,.54];
    const speeds=[1,.67,.86,.54,1.09,.74,.94,.58,.82,1.04,.69,.89];
    const lives=[307,246,388,277,424,321,359,219,401,349,283,446];
    const waits=[0,9,3,15,6,22,11,4,18,1,13,7];

    for (let i=0;i<count;i++) {
      const j=i%12;
      const a=axis+(scatter[j]-.5)*spread;
      const distance=reach*speeds[j];
      const dx=Math.cos(a*RAD)*distance;
      const dy=Math.sin(a*RAD)*distance;
      const scale=[.92,.59,1.05,.70,.82,.54,1.13,.66][i%8];
      const fill=[t.light,t.base,t.core,t.dark][i%4];

      const coordinates=style==='chip'
        ? [-.078,-.037,-.018,-.077,.083,-.026,.055,.061,-.04,.053]
        : style==='leaf'
        ? [-.13,0,-.02,-.059,.11,-.022,.14,.015,.01,.056]
        : style==='feather'
        ? [-.14,.03,-.095,-.037,.11,-.045,.045,.015,.096,.051]
        : [-.16,0,.008,-.033,.12,0,.013,.026];

      const node=c.el('polygon',{
        points:pts(u,...coordinates),
        fill,
        stroke:t.deep,
        'stroke-width':.014*u,
        'stroke-linejoin':'round'
      });

      const start=ms+waits[j];
      const life=lives[j];
      const spin=style==='chip'||style==='leaf'
        ? (i%2?-157:176)
        : (i%2?-20:26);

      motion(node,[
        [start,x+dx*.048,y+dy*.048,a,scale*.82,1,OUT],
        [start+life*.59,x+dx*.80,y+dy*.80,a+spin*.69,scale,.83],
        [start+life,x+dx,y+dy,a+spin,scale*.21,0]
      ]);
    }
  }

  function pressure(ms,radius=.75,duration=295,angle=0) {
    if (!c.hit) return;
    const g=group();
    oval(g,0,0,.24,.55,'none',t.deep,.066);
    oval(g,0,0,.24,.55,'none',t.base,.040);
    oval(g,0,0,.24,.55,'none',t.light,.014);

    motion(g,[
      [ms,0,0,angle,.13,1,SNAP],
      [ms+duration*.39,.06,0,angle,radius*1.31,.82,OUT],
      [ms+duration,.19,0,angle,radius*1.82,0]
    ]);
  }

  // A mark travelling away from the opponent after a force attack.
  function shove(ms,size=1,count=2) {
    if (!c.hit) return;
    for (let i=0;i<count;i++) {
      const g=group();
      const d='M-.17 -.40 Q.29 -.17 .32 0 Q.28 .19 -.17 .40';
      line(g,d,t.deep,.076);
      line(g,d,i%2?t.light:t.base,.045);
      line(g,'M.025 -.26 Q.28 -.095 .26 .044',t.core,.017);
      const start=ms+[0,53,108][i];
      const s=size*(1-i*.10);
      motion(g,[
        [start,.02,0,0,.25*s,.94,SNAP],
        [start+99,.40+i*.07,0,0,.93*s,.93,OUT],
        [start+230,.76+i*.09,0,0,1.08*s,.57],
        [start+416,1.09+i*.12,0,0,1.18*s,0]
      ]);
    }
  }

  return {
    u,t,d,group,path,line,poly,oval,rect,
    motion,tailFill,time,trajectory,travel,launch,
    glint,halo,debris,pressure,shove
  };
}

function arrowShape(k,g,kind=1) {
  const {t,poly,line,path}=k;
  const length=kind===2?1.06:.91;

  line(g,`M${-length} 0 L-.13 0`,t.deep,.068);
  line(g,`M${-length} 0 L-.13 0`,t.base,.039);
  line(g,`M${-length+.03} -.012 L-.18 -.012`,t.light,.012);

  poly(g,[
    -.25,-.10,-.15,-.036,0,0,-.15,.036,-.25,.10,-.205,0
  ],t.light,t.deep,.025);
  poly(g,[-.209,-.054,0,0,-.21,0],t.core);
  poly(g,[-.209,.052,0,0,-.21,0],t.dark);

  const tail=-length;
  path(g,
    `M${tail+.26} -.019 L${tail+.09} -.127
     L${tail-.07} -.116 L${tail+.041} -.012 Z`,
    t.base,t.deep,.023);
  path(g,
    `M${tail+.26} .019 L${tail+.09} .127
     L${tail-.07} .116 L${tail+.041} .012 Z`,
    t.base,t.deep,.023);
  line(g,`M${tail+.19} -.038 L${tail+.005} -.095`,t.light,.019);
  line(g,`M${tail+.19} .038 L${tail+.005} .095`,t.light,.019);
  line(g,`M${tail-.09} 0 L${tail+.045} 0`,t.dark,.036);
}

function boltShape(k,g,heavy=false) {
  const {t,poly,line,rect}=k;
  const h=heavy?.078:.060;
  const length=heavy?.82:.68;
  rect(g,-length,-h,length-.18,h*2,.012,t.dark,t.deep,.029);
  line(g,`M${-length+.04} ${-h*.45} L-.20 ${-h*.45}`,t.light,.022);
  poly(g,[-.31,-.108,-.16,-.092,0,0,-.16,.092,-.31,.108,-.25,0],
    t.base,t.deep,.031);
  poly(g,[-.24,-.072,-.155,-.061,0,0,-.28,0],t.core);
  poly(g,[-.26,0,0,0,-.16,.064,-.24,.075],t.dark);
  rect(g,-length-.035,-h*1.4,.079,h*2.8,.012,t.base,t.deep,.020);
  poly(g,[-length+.24,-h,-length+.075,-.14,-length-.025,-.135,-length+.021,-h],
    t.light,t.deep,.020);
  poly(g,[-length+.24,h,-length+.075,.14,-length-.025,.135,-length+.021,h],
    t.base,t.deep,.020);
}

function daggerShape(k,g,ornate=false) {
  const {t,poly,line,rect,oval}=k;
  rect(g,-.39,-.045,.30,.09,.025,t.dark,t.deep,.026);
  rect(g,-.44,-.069,.075,.138,.021,t.base,t.deep,.024);
  line(g,'M-.34 -.036 L-.30 .035 M-.25 -.036 L-.21 .035 M-.16 -.036 L-.12 .035',
    t.light,.017);

  poly(g,[-.13,-.17,-.05,-.14,-.022,-.052,-.022,.052,-.05,.14,-.13,.17,-.104,0],
    t.base,t.deep,.027);

  poly(g,[-.061,-.105,.12,-.092,.44,0,.12,.092,-.061,.105,-.016,0],
    t.light,t.deep,.030);
  poly(g,[-.04,-.071,.12,-.067,.44,0,-.023,0],t.core);
  poly(g,[-.023,0,.44,0,.117,.070,-.039,.074],t.base);
  line(g,'M.015 0 L.34 0',t.dark,.017);

  if (ornate) {
    oval(g,-.075,0,.051,.051,t.light,t.deep,.018);
    poly(g,[-.075,-.031,-.045,0,-.075,.031,-.105,0],t.core);
  }
}

function daggerPath(k,base,turns,spinFn=null) {
  // Offset the spinning weapon centre so the final point, not its grip,
  // arrives at the contact coordinate.
  function spin(q) {
    return spinFn ? spinFn(q) : (q-1)*turns*360;
  }
  return {
    route:{
      spot(q) {
        const p=base.spot(q);
        const a=base.facing(q)*RAD;
        const reach=.44*clamp((q-.74)/.26,0,1);
        return {
          x:p.x-Math.cos(a)*reach*k.u,
          y:p.y-Math.sin(a)*reach*k.u
        };
      },
      facing:q=>base.facing(q)
    },
    turn:spin
  };
}

function spearShape(k,g,heavy=false) {
  const {t,poly,line,rect}=k;
  const length=heavy?1.64:1.40;
  line(g,`M${-length} 0 L-.25 0`,t.deep,.091);
  line(g,`M${-length} 0 L-.25 0`,t.base,.055);
  line(g,`M${-length+.03} -.017 L-.30 -.017`,t.light,.017);

  rect(g,-.93,-.046,.28,.092,.013,t.dark,t.deep,.021);
  line(g,'M-.90 -.033 L-.84 .033 M-.82 -.033 L-.76 .033 M-.74 -.033 L-.68 .033',
    t.light,.018);
  rect(g,-.47,-.065,.15,.13,.019,t.dark,t.deep,.022);

  poly(g,[-.48,0,-.31,-.125,-.18,-.094,0,0,-.18,.094,-.31,.125],
    t.light,t.deep,.030);
  poly(g,[-.435,0,-.298,-.092,0,0],t.core);
  poly(g,[-.435,0,0,0,-.298,.093],t.base);
  line(g,'M-.39 0 L-.04 0',t.dark,.018);

  poly(g,[-length-.092,0,-length+.01,-.063,-length+.04,0,-length+.01,.063],
    t.light,t.deep,.023);
}

function rockShape(k,g,heavy=false) {
  const {t,poly,line}=k;

  poly(g,[
    -.19,-.077,-.105,-.194,.055,-.21,
    .19,-.108,.22,.023,.134,.172,
    -.027,.214,-.184,.132,-.226,.022
  ],t.base,t.deep,.036);

  poly(g,[-.186,-.073,-.10,-.165,.046,-.181,.118,-.071,-.007,-.015],
    t.light);
  poly(g,[-.185,-.056,-.012,-.014,-.035,.181,-.163,.109],
    t.dark);
  poly(g,[-.008,-.014,.122,-.066,.188,.022,.11,.145,-.034,.181],
    t.base);
  line(g,'M-.15 -.087 L-.087 -.143 L.029 -.155',t.core,.023);

  if (heavy) {
    line(g,'M-.013 -.011 L.059 .061 L.024 .14 M.061 .061 L.136 .052',
      t.deep,.022);
    poly(g,[.066,-.151,.136,-.107,.152,-.041,.112,-.073],t.core);
    poly(g,[-.133,.071,-.056,.112,-.112,.135],t.light);
  }
}

function drawLash(c,k,d,ms,wind,retract,styles) {
  const beam=c.beam();

  // Beam coordinates are authored in squares, then scaled to pixels.
  const scaled=d.replace(/-?(?:\d+\.?\d*|\.\d+)/g,n=>String(Number(n)*k.u));
  const start=wind;
  const duration=ms+retract-start;
  const contact=(ms-start)/duration;

  for (const [color,width,peak] of styles) {
    const n=c.el('path',{
      d:scaled,
      fill:'none',
      stroke:color,
      'stroke-width':width*k.u,
      'stroke-linecap':'round',
      'stroke-linejoin':'round',
      pathLength:1,
      'stroke-dasharray':'1 1',
      'stroke-dashoffset':1,
      opacity:0
    },beam);

    c.anim(n,[
      {offset:0,strokeDashoffset:1,opacity:0,easing:IN},
      {offset:contact*.27,strokeDashoffset:.89,opacity:peak*.89,easing:IN},
      {offset:contact,strokeDashoffset:0,opacity:peak,easing:OUT},
      {offset:contact+(1-contact)*.22,strokeDashoffset:.035,opacity:peak*.96,easing:IN},
      {offset:contact+(1-contact)*.67,strokeDashoffset:.64,opacity:peak*.71},
      {offset:1,strokeDashoffset:1,opacity:0}
    ],{duration,delay:start});
  }
}

function whipWind(k,wind,size=1) {
  const {t,group,line,motion}=k;
  const g=group();
  const d='M-.26 .045 C-.35 -.42 .30 -.47 .28 -.04 C.26 .30 -.19 .29 -.11 .04';
  line(g,d,t.deep,.086);
  line(g,d,t.base,.052);
  line(g,'M-.26 .045 C-.35 -.42 .30 -.47 .28 -.04',t.light,.021);

  motion(g,[
    [0,-.05,0,-30,.47*size,0,WIND],
    [wind,.025,0,11,size,.94,OUT],
    [wind+77,.08,0,56,.74*size,.70],
    [wind+171,.16,0,101,.21*size,0]
  ],'from');
}

export const RANGED = {
  // A crisp bow release, a feathered arrow and a thin wake that ends in a tiny shower of splinters.
  'arrow-1': c=>{
    const k=kit(c);
    const { t, group, poly, line, tailFill, time, trajectory, travel, launch, glint, debris } = k;
    const wind=42;
    const ms=time(15,wind);
    const route=trajectory({
      arc:-.075,
      progress:q=>q*(1.08-.08*q)
    });

    launch(wind,'bow',.84);

    const g=group();
    poly(g,[-1.65,0,-.77,-.084,-.26,0,-.77,.084],tailFill(.79));
    line(g,'M-1.42 0 L-.73 0',t.light,.018,.76);
    arrowShape(k,g);

    travel(g,route,ms,{
      wind,steps:22,fade:187,embed:true,carry:.105,recoil:2.7,
      scale:q=>.88+.12*Math.sin(q*PI*.5)
    });

    glint(ms,.67,0,147);
    debris(ms,5,.65,5,143);
    return ms;
  },

  // An arrow climbs in a high arc, banks into a steep dive and drives home between two sweeping wakes.
  'arrow-2': c=>{
    const k=kit(c);
    const { t, group, path, line, tailFill, time, trajectory, travel, launch, halo, glint, debris, pressure } = k;

    const wind=67;
    const ms=time(10.8,wind,185,13);
    const route=trajectory({
      lob:clamp(k.d*.18,.18,1.04),
      arc:-.12,
      progress:q=>.74*q+.26*q*q
    });

    launch(wind,'bow',1.13);

    const g=group();
    const fill=tailFill(.93);

    path(g,
      'M-1.99 -.25 Q-1.32 -.23 -.60 -.06 L-.30 0 Q-1.11 -.09 -1.99 -.25 Z',
      fill);
    path(g,
      'M-1.82 .30 Q-1.26 .19 -.65 .06 L-.30 0 Q-1.06 .18 -1.82 .30 Z',
      fill);
    line(g,'M-1.69 -.21 Q-1.19 -.19 -.67 -.07',t.base,.026);
    line(g,'M-1.51 .22 Q-1.01 .14 -.58 .055',t.light,.024);
    arrowShape(k,g,2);

    travel(g,route,ms,{
      wind,steps:38,fade:282,embed:true,carry:.16,recoil:-4,
      scale:q=>.86+.39*Math.sin(PI*q)+.14*q
    });

    halo(ms,.76,238);
    pressure(ms,.80,255,0);
    glint(ms,.90,-10,171);
    debris(ms,8,.89,10,176);
    return ms;
  },

  // A feathered shaft weaves through a pair of crossing slipstreams before straightening for the hit.
  'arrow-3': c=>{
    const k=kit(c);
    const { t, group, line, poly, time, trajectory, travel, launch, glint, debris } = k;
    const wind=51;
    const ms=time(12.6,wind,176);
    const route=trajectory({
      wave:.33,cycles:1.08,
      progress:q=>q*q*(2-q)
    });

    launch(wind,'bow',.91);

    for (const side of [-1,1]) {
      const ribbon=group();
      const y=side;
      line(ribbon,
        `M-1.24 ${.095*y} Q-.98 ${-.21*y} -.68 ${.022*y}
         Q-.39 ${.215*y} -.11 0`,t.deep,.049);
      line(ribbon,
        `M-1.24 ${.095*y} Q-.98 ${-.21*y} -.68 ${.022*y}
         Q-.39 ${.215*y} -.11 0`,side===1?t.light:t.base,.024);

      travel(ribbon,route,ms,{
        wind,steps:36,fade:144,carry:.17,
        scale:q=>.82+.18*Math.sin(PI*q),
        alpha:.69
      });
    }

    const g=group();
    arrowShape(k,g);
    poly(g,[-.53,-.034,-.47,-.085,-.40,-.034,-.47,.034],t.light,t.deep,.016);

    travel(g,route,ms,{
      wind,steps:38,fade:225,embed:true,carry:.12,recoil:5,
      scale:q=>.91+.14*Math.sin(PI*q)
    });

    glint(ms,.77,17,159);
    debris(ms,6,.74,3,175,'feather');
    return ms;
  },

  // A heavy arbalest bolt punches through two pressure collars and drives a blunt shock front into the target.
  'bolt-2': c=>{
    const k=kit(c);
    const { t, group, poly, line, oval, time, trajectory, travel, launch, tailFill, halo, glint, debris, pressure } = k;

    const wind=39;
    const ms=time(20.5,wind,145,0,755);
    const route=trajectory({
      progress:q=>q*(1.17-.17*q)
    });

    launch(wind,'rail',1.22);

    const wake=group();
    const fill=tailFill();
    poly(wake,[-1.66,-.19,-.41,-.096,-.12,0,-.60,-.026],fill);
    poly(wake,[-1.66,.19,-.41,.096,-.12,0,-.60,.026],fill);
    line(wake,'M-1.45 -.15 L-.50 -.074',t.base,.032);
    line(wake,'M-1.26 .144 L-.39 .062',t.light,.025);

    travel(wake,route,ms,{
      wind,steps:20,fade:151,carry:.15,alpha:.93
    });

    for (let i=0;i<2;i++) {
      const collar=group();
      const x=-.82-i*.42;
      oval(collar,x,0,.077,.245+i*.037,'none',t.deep,.057);
      oval(collar,x,0,.077,.245+i*.037,'none',i?t.base:t.light,.030);

      travel(collar,route,ms,{
        wind,steps:20,fade:168+i*41,carry:.08,
        scale:q=>.60+.56*Math.sin(PI*q*.81),
        alpha:.74
      });
    }

    const g=group();
    boltShape(k,g,true);
    poly(g,[-.49,-.082,-.41,-.114,-.35,-.077,-.35,.077,-.41,.114,-.49,.082],
      t.light,t.deep,.019);
    line(g,'M-.433 -.079 L-.433 .079',t.dark,.023);

    travel(g,route,ms,{
      wind,steps:20,fade:243,embed:true,carry:.145,recoil:-2.5,
      scale:q=>1+.11*q
    });

    halo(ms,.77,242);
    pressure(ms,.89,278);
    glint(ms,1.03,0,157);
    debris(ms,8,.91,0,158,'chip');
    return ms;
  },

  // A narrow quarrel flies under tension, then two folded steel barbs snap open as it bites.
  'bolt-3': c=>{
    const k=kit(c);
    const { t, group, line, poly, time, trajectory, travel, motion, launch, glint, debris } = k;

    const wind=31;
    const ms=time(22.5,wind,140,0,720);
    const route=trajectory();

    launch(wind,'rail',.91);

    const g=group();
    line(g,'M-1.19 -.081 L-.29 -.036',t.deep,.047);
    line(g,'M-1.19 -.081 L-.29 -.036',t.base,.025);
    line(g,'M-1.11 .074 L-.26 .036',t.light,.024);
    boltShape(k,g);

    poly(g,[-.43,-.073,-.17,-.069,-.26,-.10,-.38,-.115],t.light,t.deep,.019);
    poly(g,[-.43,.073,-.17,.069,-.26,.10,-.38,.115],t.base,t.deep,.019);

    travel(g,route,ms,{
      wind,steps:20,fade:321,embed:true,carry:.076,recoil:1.4
    });

    if (c.hit) {
      for (const s of [-1,1]) {
        const barb=group();
        poly(barb,[
          .016,0,-.16,-.046*s,-.39,-.038*s,
          -.27,.077*s,-.32,.164*s,-.09,.078*s
        ],t.base,t.deep,.029);
        poly(barb,[0,0,-.17,-.023*s,-.34,-.022*s,-.12,.028*s],t.core);

        motion(barb,[
          [ms,-.085,0,0,.24,1,SNAP],
          [ms+48,-.082,0,-42*s,1.02,1,OUT],
          [ms+92,-.088,0,-33*s,.93,.98],
          [ms+213,-.083,0,-37*s,.89,.76],
          [ms+355,-.10,0,-42*s,.64,0]
        ]);
      }
    }

    glint(ms,.76,0,147);
    debris(ms+19,6,.68,10,218,'chip');
    return ms;
  },

  // A spinning dagger paints two broad mirrored crescents that flare apart when the blade embeds.
  'dagger-2': c=>{
    const k=kit(c);
    const { t, group, path, line, time, trajectory, travel, launch, motion, halo, glint, debris } = k;

    const wind=57;
    const ms=time(10.7,wind,212);
    const base=trajectory({
      lob:clamp(k.d*.10,.11,.61),
      arc:.13
    });
    const knife=daggerPath(k,base,2.25);

    launch(wind,'throw',1.12);

    const wheel=group();
    for (const s of [-1,1]) {
      path(wheel,
        `M${-.48*s} ${-.11*s}
         Q${-.45*s} ${-.54*s} ${.07*s} ${-.52*s}
         Q${.39*s} ${-.48*s} ${.48*s} ${-.17*s}
         Q${.24*s} ${-.44*s} ${-.075*s} ${-.37*s}
         Q${-.31*s} ${-.34*s} ${-.48*s} ${-.11*s} Z`,
        t.base,t.deep,.027,.89);
      line(wheel,
        `M${-.42*s} ${-.22*s}
         Q${-.26*s} ${-.61*s} ${.16*s} ${-.47*s}
         Q${.36*s} ${-.40*s} ${.45*s} ${-.21*s}`,
        t.light,.026);
    }

    travel(wheel,knife.route,ms,{
      wind,steps:52,turn:knife.turn,fade:165,
      carry:.11,alpha:.84,
      scale:q=>.70+.35*Math.sin(q*PI)+.18*q
    });

    const g=group();
    daggerShape(k,g,true);
    travel(g,knife.route,ms,{
      wind,steps:52,turn:knife.turn,fade:265,
      embed:true,carry:.105,recoil:6
    });

    if (c.hit) {
      for (const s of [-1,1]) {
        const slash=group();
        const d=`M-.38 0 Q-.16 ${-.45*s} .29 ${-.34*s} Q.45 ${-.28*s} .50 ${-.1*s}`;
        line(slash,d,t.deep,.077);
        line(slash,d,t.base,.046);
        line(slash,d,t.core,.018);
        motion(slash,[
          [ms,0,0,-17*s,.41,.97,SNAP],
          [ms+94,.025,-.11*s,11*s,1,.83,OUT],
          [ms+310,.15,-.37*s,48*s,.81,0]
        ]);
      }
    }

    halo(ms,.74,234);
    glint(ms,.97,-16,178);
    debris(ms,7,.83,0,236);
    return ms;
  },

  // The knife sails handle-first, flips violently in the last stretch and punches in point-first.
  'dagger-3': c=>{
    const k=kit(c);
    const { t, group, line, poly, time, trajectory, travel, launch, glint, debris } = k;

    const wind=48;
    const ms=time(11.8,wind,192);
    const base=trajectory({
      arc:.34,
      progress:q=>.80*q+.20*q*q
    });

    const spinFn=q=>{
      if (q<.57) {
        return -540+360*(q/.57);
      }
      const v=(q-.57)/.43;
      return -180+180*(v*v*(3-2*v));
    };

    const knife=daggerPath(k,base,1.5,spinFn);
    launch(wind,'throw',.89);

    const slip=group();
    poly(slip,[-1.10,.01,-.43,-.091,-.19,0,-.43,.091],t.base,null,0,.47);
    line(slip,'M-1.18 .025 Q-.77 -.09 -.35 0',t.light,.023,.89);

    travel(slip,base,ms,{
      wind,steps:26,fade:116,alpha:.75,carry:.06
    });

    const g=group();
    daggerShape(k,g,true);
    travel(g,knife.route,ms,{
      wind,steps:48,turn:knife.turn,fade:244,
      embed:true,carry:.105,recoil:-7
    });

    const flip=group();
    line(flip,'M-.37 .11 Q-.20 .54 .19 .34 Q.42 .24 .35 -.04',
      t.deep,.055);
    line(flip,'M-.37 .11 Q-.20 .54 .19 .34 Q.42 .24 .35 -.04',
      t.light,.029);
    line(flip,'M.16 .34 Q.35 .26 .36 .07',t.core,.019);
    travel(flip,knife.route,ms,{
      wind,steps:48,turn:knife.turn,fade:135,carry:.09,
      alpha:q=>q<.48?0:Math.sin(PI*(q-.48)/.52)*.92
    });

    glint(ms,.81,-11,155);
    debris(ms,6,.76,-6,134);
    return ms;
  },

  // A great throwing spear rises overhead, grows in silhouette and plunges through a spreading impact crown.
  'javelin-2': c=>{
    const k=kit(c);
    const { t, group, path, line, time, trajectory, travel, launch, tailFill, halo, glint, debris, pressure, motion } = k;

    const wind=75;
    const ms=time(8.9,wind,222,18);
    const route=trajectory({
      lob:clamp(k.d*.22,.18,1.12),
      progress:q=>.57*q+.43*q*q
    });

    launch(wind,'throw',1.14);

    const wake=group();
    const fill=tailFill(.90);
    path(wake,
      'M-2.16 -.21 Q-1.45 -.31 -.40 -.039 L-.21 0 L-1.07 -.061 Z',fill);
    path(wake,
      'M-2.03 .29 Q-1.29 .19 -.40 .039 L-.21 0 L-1.16 .16 Z',fill);
    line(wake,'M-1.93 -.18 Q-1.31 -.23 -.68 -.085',t.light,.028);
    line(wake,'M-1.92 .25 Q-1.32 .17 -.71 .089',t.base,.034);

    travel(wake,route,ms,{
      wind,steps:44,fade:194,carry:.20,
      scale:q=>.77+.42*Math.sin(PI*q)+.22*q
    });

    const g=group();
    spearShape(k,g,true);

    travel(g,route,ms,{
      wind,steps:44,fade:361,embed:true,carry:.19,recoil:-5.5,
      scale:q=>.79+.43*Math.sin(PI*q)+.25*q
    });

    if (c.hit) {
      for (let i=0;i<4;i++) {
        const crown=group();
        const a=[-62,-25,32,74][i];
        const s=[.83,1,.71,.92][i];
        path(crown,
          'M0 0 Q.11 -.17 .38 -.22 L.56 -.10 Q.30 -.16 .17 .02 Z',
          t.base,t.deep,.025);
        line(crown,'M.045 -.015 Q.22 -.23 .47 -.145',t.light,.018);
        const start=ms+[2,0,10,5][i];
        motion(crown,[
          [start,0,0,a,.18,1,SNAP],
          [start+99,.08,0,a,s,.88,OUT],
          [start+295,.16,0,a+11,s*1.32,0]
        ]);
      }
    }

    halo(ms,.91,275);
    pressure(ms,.90,325);
    glint(ms,1.10,6,180);
    debris(ms,7,.97,5,211,'chip');
    return ms;
  },

  // A hooked handaxe tumbles through a broad throwing arc, lands edge-first and rocks back on its haft.
  'javelin-3': c=>{
    const k=kit(c);
    const { t, group, path, line, poly, rect, time, trajectory, travel, launch, glint, debris } = k;

    const wind=59;
    const ms=time(10.4,wind,194);
    const base=trajectory({
      lob:clamp(k.d*.11,.14,.69),
      arc:.18
    });

    launch(wind,'throw',1);

    const axeRoute={
      spot(q) {
        const p=base.spot(q);
        const a=base.facing(q)*RAD;
        const reach=.39*clamp((q-.75)/.25,0,1);
        return {
          x:p.x-Math.cos(a)*reach*c.u,
          y:p.y-Math.sin(a)*reach*c.u
        };
      },
      facing:q=>base.facing(q)
    };
    const turn=q=>-630*(1-q);

    const wake=group();
    path(wake,
      'M-.45 .10 Q-.20 .64 .32 .33 Q.50 .20 .48 -.04 Q.31 .35 -.05 .29 Z',
      t.base,t.deep,.024,.81);
    line(wake,'M-.40 .18 Q-.13 .58 .31 .31 Q.45 .20 .48 .01',
      t.light,.026);

    travel(wake,axeRoute,ms,{
      wind,steps:43,turn,fade:145,carry:.13,alpha:.82
    });

    const g=group();
    rect(g,-.59,-.048,.87,.096,.035,t.dark,t.deep,.026);
    line(g,'M-.53 -.016 L.13 -.016',t.light,.019);
    rect(g,-.52,-.067,.19,.134,.024,t.base,t.deep,.024);
    line(g,'M-.49 -.05 L-.45 .05 M-.41 -.05 L-.37 .05',t.dark,.019);

    path(g,
      'M.01 -.17 L.24 -.34 Q.50 -.12 .39 .15 L.25 .35 Q.09 .21 -.01 .18 Q.11 0 .01 -.17 Z',
      t.base,t.deep,.037);
    path(g,
      'M.24 -.34 Q.50 -.12 .39 .15 L.25 .35 L.19 .24 Q.34 -.06 .24 -.34 Z',
      t.light);
    line(g,'M.258 -.30 Q.48 -.11 .37 .15 L.25 .32',t.core,.028);
    poly(g,[.07,-.12,.17,-.16,.23,-.035,.14,.052],t.dark,t.deep,.022);

    travel(g,axeRoute,ms,{
      wind,steps:46,turn,fade:309,embed:true,
      carry:.10,recoil:12,scale:q=>.83+.17*q
    });

    glint(ms,.94,23,179);
    debris(ms,8,.91,19,188,'chip');
    return ms;
  },

  // A small faceted stone whips out of a sling, skims forward and scatters gritty fragments.
  'stone-1': c=>{
    const k=kit(c);
    const { t, group, line, poly, tailFill, time, trajectory, travel, launch, glint, debris } = k;

    const wind=52;
    const ms=time(14.3,wind,154);
    const route=trajectory({
      arc:-.15,
      lob:clamp(k.d*.034,.045,.24)
    });

    launch(wind,'sling',.87);

    const wake=group();
    poly(wake,[-.91,0,-.15,-.105,.025,0,-.15,.105],tailFill(.82));
    line(wake,'M-.71 .025 L-.17 .015',t.light,.024);

    travel(wake,route,ms,{
      wind,steps:24,fade:110,carry:.12
    });

    const g=group();
    rockShape(k,g);

    travel(g,route,ms,{
      wind,steps:27,spin:1.42,face:false,fade:108,carry:.12,
      scale:q=>.77+.09*Math.sin(PI*q)
    });

    glint(ms,.70,12,145);
    debris(ms,6,.69,9,193,'chip');
    return ms;
  },

  // A tumbling boulder climbs slowly, hangs at the apex and crashes into a widening ring of rubble.
  'stone-2': c=>{
    const k=kit(c);
    const { t, group, path, line, time, trajectory, travel, launch, halo, glint, debris, motion } = k;

    const wind=78;
    const ms=time(7.8,wind,246,23);
    const route=trajectory({
      lob:clamp(k.d*.23,.22,1.08),
      progress:q=>.72*q+.28*q*q
    });

    launch(wind,'throw',1.18);

    const wake=group();
    path(wake,
      'M-1.05 -.25 Q-.53 -.25 -.10 -.12 L.04 0 Q-.57 -.13 -1.05 -.25 Z',
      t.base,null,0,.56);
    path(wake,
      'M-.87 .24 Q-.45 .16 -.08 .12 L.02 0 Q-.54 .11 -.87 .24 Z',
      t.light,null,0,.48);
    line(wake,'M-.89 -.19 Q-.44 -.19 -.16 -.12',t.dark,.035);

    travel(wake,route,ms,{
      wind,steps:38,fade:144,carry:.19,
      scale:q=>.90+.32*Math.sin(PI*q)
    });

    const g=group();
    rockShape(k,g,true);
    travel(g,route,ms,{
      wind,steps:42,spin:1.17,face:false,fade:169,carry:.12,
      scale:q=>1.28+.61*Math.sin(PI*q)+.22*q,
      followScale:.30
    });

    if (c.hit) {
      c.ring(c.to,1.04,t.deep,397,ms,.066);
      c.ring(c.to,1.02,t.light,382,ms,.027);

      const rotations=[-15,61,139,211,288];
      for (let i=0;i<5;i++) {
        const crack=group();
        const d=i%2
          ? 'M0 0 L.22 -.077 L.38 .011 L.60 -.07 L.79 .015 M.38 .011 L.51 .13'
          : 'M0 0 L.17 .06 L.31 -.03 L.54 .07 L.75 -.018 M.54 .07 L.61 .19';
        line(crack,d,t.deep,.053);
        line(crack,d,t.base,.024);
        const s=[1,.78,.91,1.10,.84][i];
        const a=rotations[i];
        const start=ms+[0,9,17,4,13][i];

        motion(crack,[
          [start,0,0,a,.12,1,SNAP],
          [start+91,0,0,a,s,1],
          [start+230,0,0,a,s,.70],
          [start+492,0,0,a,s,0]
        ]);
      }
    }

    halo(ms,.99,292,.80);
    glint(ms,1.06,-13,184);
    debris(ms,11,1.13,10,333,'chip');
    return ms;
  },

  // A flat stone skips twice across the map, loses height with each bounce and clips the target on the last hop.
  'stone-3': c=>{
    const k=kit(c);
    const { t, group, line, oval, poly, time, trajectory, travel, launch, glint, debris } = k;

    const wind=49;
    const ms=time(10.8,wind,236,14);

    const route=trajectory({
      custom:(q,lateral)=>{
        let z,height;
        if (q<.42) {
          z=q/.42;
          height=.48;
        } else if (q<.75) {
          z=(q-.42)/.33;
          height=.31;
        } else {
          z=(q-.75)/.25;
          height=.18;
        }
        const altitude=height*Math.sin(PI*z)*lateral;
        return {
          x:-Math.sin(c.ang*RAD)*altitude,
          y:-Math.cos(c.ang*RAD)*altitude
        };
      }
    });

    launch(wind,'sling',.91);

    const wake=group();
    poly(wake,[-.73,-.04,-.15,-.09,.03,0,-.15,.09],
      t.base,t.deep,.018,.65);
    line(wake,'M-.61 -.025 L-.13 0',t.light,.021);

    travel(wake,route,ms,{
      wind,steps:60,fade:105,carry:.13,alpha:.79
    });

    const g=group();
    poly(g,[-.22,-.025,-.13,-.11,.10,-.108,.214,-.016,.15,.094,-.095,.112,-.211,.051],
      t.base,t.deep,.035);
    poly(g,[-.18,-.018,-.115,-.082,.08,-.085,.17,-.015,-.02,.009],
      t.light);
    line(g,'M-.14 -.043 L-.04 -.073 L.062 -.067',t.core,.019);

    travel(g,route,ms,{
      wind,steps:60,spin:2.5,face:false,fade:124,carry:.16,
      scale:q=>.86+.08*Math.abs(Math.sin(PI*q*3))
    });

    // These are intermediate ground skips, never target impacts.
    // At short range omit them rather than draw against either token.
    if (k.d>2.8) {
      [.42,.75].forEach((q,i)=>{
        const p=route.spot(q);
        const at=wind+(ms-wind)*q;
        const ripple=group();
        oval(ripple,0,0,.31,.11,'none',t.deep,.043);
        oval(ripple,0,0,.31,.11,'none',t.light,.022);
        const frames=[
          {offset:0,transform:c.at(p,.30,c.ang),opacity:.77},
          {offset:.42,transform:c.at(p,.82,c.ang),opacity:.56},
          {offset:1,transform:c.at(p,1.28,c.ang),opacity:0}
        ];

        c.anim(ripple,frames,{
          duration:174-i*18,
          delay:at,
          easing:'ease-out'
        });
      });
    }

    glint(ms,.70,9,145);
    debris(ms,6,.76,6,173,'chip');
    return ms;
  },

  // A slender leather lash uncoils in an S-curve, cracks sharply at the tip and snaps back.
  'whip-1': c=>{
    const k=kit(c);
    const { t, d:x, time, glint, debris } = k;

    const wind=51;
    const ms=time(22,wind,140,0,642);
    const amplitude=.15+.32*clamp(x/3,0,1);

    whipWind(k,wind,.89);

    const d=`M0 0
      C${x*.14} ${-amplitude} ${x*.27} ${-amplitude} ${x*.44} 0
      C${x*.65} ${amplitude} ${x*.81} ${amplitude*.65} ${x} 0`;

    drawLash(c,k,d,ms,wind,228,[
      [t.deep,.089,1],
      [t.base,.055,1],
      [t.light,.018,.93]
    ]);

    glint(ms,.75,33,131);
    debris(ms,5,.73,21,135);
    return ms;
  },

  // Three tapered air strokes gather into a curved front and shove forward through the target.
  'gust-1': c=>{
    const k=kit(c);
    const { t, group, path, line, time, trajectory, travel, launch, shove, debris } = k;

    const wind=36;
    const ms=time(17.5,wind,149,0,790);
    const route=trajectory({
      progress:q=>q*(1.09-.09*q)
    });

    launch(wind,'throw',.80);

    const g=group();

    path(g,
      'M-.42 -.41 Q-.04 -.32 0 0 Q-.035 .33 -.42 .41 Q-.19 .21 -.17 0 Q-.20 -.25 -.42 -.41 Z',
      t.base,t.deep,.029);
    line(g,'M-.40 -.38 Q-.02 -.29 -.017 0 Q-.04 .29 -.40 .38',t.core,.026);

    path(g,
      'M-1.03 -.23 Q-.58 -.31 -.23 -.13 L-.19 -.06 Q-.60 -.23 -1.03 -.23 Z',
      t.light,t.deep,.018);
    path(g,
      'M-.91 .19 Q-.51 .26 -.21 .12 L-.22 .052 Q-.62 .18 -.91 .19 Z',
      t.base,t.deep,.018);
    line(g,'M-1.18 0 L-.31 0',t.light,.025,.81);

    travel(g,route,ms,{
      wind,steps:25,fade:190,carry:.55,
      scale:q=>.49+.51*Math.sqrt(q)
    });

    shove(ms,.82,2);
    debris(ms,4,.80,0,112,'leaf');
    return ms;
  },

  // A broad moving wall of compressed air builds behind a bright pressure edge and breaks into forward-moving crescents.
  'gust-2': c=>{
    const k=kit(c);
    const { t, group, path, line, tailFill, time, trajectory, travel, launch, pressure, shove, debris } = k;

    const wind=61;
    const ms=time(12.8,wind,189,0,891);
    const route=trajectory({
      progress:q=>.70*q+.30*q*q
    });

    launch(wind,'throw',1.05);

    const body=group();
    const fill=tailFill(.88);

    path(body,
      'M-1.52 -.61 Q-.84 -.83 -.34 -.66 Q.16 -.30 -.05 .26 Q-.15 .58 -.50 .72 Q-.36 .13 -1.52 -.61 Z',
      fill);
    path(body,
      'M-1.74 .48 Q-.69 .64 -.29 .31 L-.13 .04 Q-.74 .28 -1.74 .48 Z',
      fill);
    line(body,'M-1.51 -.45 Q-.83 -.67 -.37 -.50',t.base,.041);
    line(body,'M-1.63 .37 Q-.89 .54 -.38 .35',t.light,.030);
    line(body,'M-1.21 -.064 Q-.63 -.14 -.24 -.03',t.light,.023);

    travel(body,route,ms,{
      wind,steps:30,fade:242,carry:.63,
      scale:q=>.47+.58*Math.sqrt(q),alpha:.90
    });

    const wall=group();
    path(wall,
      'M-.55 -.83 Q.01 -.62 .021 -.055 Q.03 .52 -.55 .83 Q-.25 .41 -.28 0 Q-.24 -.42 -.55 -.83 Z',
      t.base,t.deep,.041);
    path(wall,
      'M-.44 -.70 Q.01 -.43 .005 .01 Q-.008 .50 -.47 .73 Q-.12 .34 -.13 .01 Q-.12 -.37 -.44 -.70 Z',
      t.light);
    line(wall,'M-.49 -.77 Q-.006 -.52 .005 0 Q-.012 .53 -.49 .76',
      t.core,.034);

    for (const s of [-1,1]) {
      const y=s;
      const d=`M-.59 ${.73*y}
        C-.97 ${.94*y} -1.08 ${.52*y} -.82 ${.45*y}
        Q-.65 ${.39*y} -.67 ${.54*y}`;
      line(wall,d,t.deep,.067);
      line(wall,d,t.base,.039);
    }

    travel(wall,route,ms,{
      wind,steps:30,fade:220,carry:.58,
      scale:q=>.38+.62*Math.sqrt(q)
    });

    pressure(ms,1.04,325);
    shove(ms,1.20,3);
    debris(ms,8,1.11,0,143,'leaf');
    return ms;
  },

  // A corkscrew of wind rolls across the map, carrying loose leaves around its rim before flinging them forward.
  'gust-3': c=>{
    const k=kit(c);
    const { t, group, path, line, poly, time, trajectory, travel, launch, shove, debris } = k;
    const wind=57;
    const ms=time(13.9,wind,181,0,850);
    const route=trajectory({
      wave:.13,cycles:.8,
      progress:q=>.84*q+.16*q*q
    });

    launch(wind,'throw',.98);

    const wake=group();
    line(wake,'M-1.03 -.13 Q-.84 -.25 -.52 -.15 Q-.31 -.08 -.14 -.11',
      t.base,.035);
    line(wake,'M-1.11 .16 Q-.61 .31 -.25 .12',t.light,.025);
    line(wake,'M-.85 0 L-.27 0',t.dark,.039);

    travel(wake,route,ms,{
      wind,steps:32,fade:171,carry:.61,alpha:.79
    });

    const wheel=group();

    for (const s of [-1,1]) {
      path(wheel,
        `M${-.49*s} ${.12*s}
         Q${-.54*s} ${-.38*s} ${-.08*s} ${-.52*s}
         Q${.42*s} ${-.62*s} ${.55*s} ${-.10*s}
         Q${.68*s} ${.29*s} ${.24*s} ${.43*s}
         Q${.45*s} ${.22*s} ${.37*s} ${-.02*s}
         Q${.29*s} ${-.36*s} ${-.06*s} ${-.34*s}
         Q${-.33*s} ${-.27*s} ${-.49*s} ${.12*s} Z`,
        t.base,t.deep,.027,.88);
      line(wheel,
        `M${-.47*s} ${.025*s}
         Q${-.45*s} ${-.41*s} ${-.08*s} ${-.48*s}
         Q${.41*s} ${-.57*s} ${.52*s} ${-.10*s}`,
        t.light,.029);
    }

    line(wheel,
      'M-.24 .13 C-.30 -.12 -.02 -.28 .15 -.16 C.35 -.01 .13 .20 -.01 .10',
      t.deep,.063);
    line(wheel,
      'M-.24 .13 C-.30 -.12 -.02 -.28 .15 -.16 C.35 -.01 .13 .20 -.01 .10',
      t.core,.029);

    travel(wheel,route,ms,{
      wind,steps:48,spin:1.34,face:false,
      fade:239,carry:.71,recoil:86,
      scale:q=>.51+.46*Math.sqrt(q)
    });

    const leaves=group();
    const positions=[
      [-.52,-.17,23],
      [.24,-.50,-24],
      [.53,.13,40],
      [-.13,.54,74],
      [-.44,.31,-12]
    ];

    for (let i=0;i<positions.length;i++) {
      const [x,y,a]=positions[i];
      const cs=Math.cos(a*RAD);
      const sn=Math.sin(a*RAD);
      const polygon=[];
      const shape=[-.098,0,-.022,-.047,.091,-.012,.047,.037,-.015,.044];

      for (let j=0;j<shape.length;j+=2) {
        polygon.push(
          x+shape[j]*cs-shape[j+1]*sn,
          y+shape[j]*sn+shape[j+1]*cs
        );
      }

      poly(leaves,polygon,i%2?t.base:t.light,t.deep,.017);
    }

    travel(leaves,route,ms,{
      wind,steps:48,spin:1.05,face:false,
      fade:265,carry:.82,recoil:107,
      scale:q=>.55+.50*Math.sqrt(q)
    });

    shove(ms,.92,2);
    debris(ms,7,1.03,0,137,'leaf');
    return ms;
  },
};
