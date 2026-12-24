# -*- coding: utf-8 -*-
# Procedurally generate the monster / bubble / revive audio cues used by the web game.
# All sounds are project-original (synthesized with numpy); no third-party audio is bundled.
import os, wave
import numpy as np
SR=44100
OUT=os.path.join(r'D:\软件工程设计\3D-Game-TermProject','game','assets','audio')
os.makedirs(OUT,exist_ok=True)
rng=np.random.default_rng(20261222)
def t_axis(d): return np.arange(int(SR*d))/SR
def env_ad(t,attack,decay,power=1.0):
    return np.minimum(1.0,t/max(attack,1e-5))*np.exp(-np.maximum(0,t-attack)*decay)**power
def sine(freq,d,phase=0): return np.sin(2*np.pi*freq*t_axis(d)+phase)
def tone(freq,d,shape='sine',detune=0.0):
    t=t_axis(d); f=freq*(1+detune)
    if shape=='sine': return np.sin(2*np.pi*f*t)
    if shape=='saw':
        out=np.zeros_like(t)
        k=1
        while k*f<SR/2.1 and k<=18:
            out += np.sin(2*np.pi*k*f*t)/k
            k+=1
        return out*0.62
    if shape=='square':
        out=np.zeros_like(t)
        k=1
        while k*f<SR/2.1 and k<=18:
            out += np.sin(2*np.pi*k*f*t)/k
            k+=2
        return out*0.78
    return np.sin(2*np.pi*f*t)
def lowpass(x, cutoff):
    a=np.exp(-2*np.pi*cutoff/SR)
    y=np.empty_like(x); acc=0.0
    for i,v in enumerate(x):
        acc = (1-a)*v + a*acc; y[i]=acc
    return y
def highpass(x, cutoff):
    return x-lowpass(x, cutoff)
def add(buf, x, at, gain=1.0):
    i=int(at*SR)
    if i>=len(buf): return
    n=min(len(x),len(buf)-i)
    buf[i:i+n]+=x[:n]*gain
def fade_edges(x, a=0.004, b=0.02):
    n=len(x); na=int(a*SR); nb=int(b*SR)
    if na>0: x[:na]*=np.linspace(0,1,na)
    if nb>0: x[-nb:]*=np.linspace(1,0,nb)
    return x
def stereo(left,right): return np.stack([left,right],axis=1)
def write_wav(name, data):
    data=np.asarray(data,dtype=np.float64)
    peak=float(np.max(np.abs(data))) or 1.0
    if peak>0.995: data=data*(0.995/peak)
    pcm=np.int16(np.clip(data,-1,1)*32767)
    channels=1 if pcm.ndim==1 else pcm.shape[1]
    with wave.open(os.path.join(OUT,name),'wb') as w:
        w.setnchannels(channels); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
    print('wrote',name,'seconds',round(len(data)/SR,2),'channels',channels,'peak',round(peak,3))
# ---------- Monster lock-on alert: 1.25s ----------
D=1.32; mix=np.zeros(int(SR*D))
t=t_axis(0.65)
boom=np.sin(2*np.pi*(72*np.exp(-t*1.65)+38)*t)*env_ad(t,0.008,5.2)
boom+=0.35*np.sin(2*np.pi*(160*np.exp(-t*2.1)+50)*t)*env_ad(t,0.005,8)
add(mix,boom,0,0.85)
for at,freq,dur,g in [(0.02,932.33,0.36,0.30),(0.17,1108.73,0.42,0.26),(0.30,1244.51,0.50,0.20)]:
    tt=t_axis(dur)
    gate=(np.sin(2*np.pi*22*tt)>0).astype(float)*0.6+0.4 # slight alarm tremolo
    beep=(np.sin(2*np.pi*freq*tt)+0.25*np.sin(2*np.pi*freq*2.01*tt))*np.exp(-tt*3.8)*gate
    add(mix,beep,at,g)
# short dissonant noise scrape
n=rng.normal(0,1,int(SR*0.28)); n=highpass(n,1200)*env_ad(t_axis(0.28),0.005,16)
add(mix,n,0.05,0.10)
mix=fade_edges(mix,0.006,0.08)
write_wav('monster_lock.wav',stereo(mix*0.92,mix*0.88))
# ---------- Chase music loop: 15.0 s (32 beats @ 128 BPM) ----------
BPM=128.0; beat=60.0/BPM; bars=8; total=bars*4*beat
L=np.zeros(int(SR*total)); R=np.zeros(int(SR*total))
def add_st(x,at,gain=1.0,pan=0.0):
    l=np.sqrt((1-pan)/2)*1.414; r=np.sqrt((1+pan)/2)*1.414
    add(L,x,at,gain*l); add(R,x,at,gain*r)
# kick
def kick():
    tt=t_axis(0.46); f=48+140*np.exp(-tt*22)
    return (np.sin(2*np.pi*np.cumsum(f)/SR)*np.exp(-tt*7.5)+0.25*np.exp(-tt*40)*rng.normal(0,1,len(tt)))
def snare():
    tt=t_axis(0.23); noise=highpass(rng.normal(0,1,len(tt)),1400)*np.exp(-tt*20)
    return noise+0.35*np.sin(2*np.pi*176*tt)*np.exp(-tt*25)
def hat(open_=False):
    dur=0.16 if open_ else 0.055; tt=t_axis(dur)
    return highpass(rng.normal(0,1,len(tt)),6500)*np.exp(-tt*(18 if open_ else 65))
def bass(freq,dur,level=.55):
    x=tone(freq,dur,'saw')+0.5*tone(freq*0.5,dur,'square')
    x=lowpass(x,220)*env_ad(t_axis(dur),0.008,2.5)
    return x*level
def pluck(freq,dur,level=.35,shape='saw',decay=8.0,cut=1800):
    x=tone(freq,dur,shape)+0.4*tone(freq*2.003,dur,'sine')
    return lowpass(x,cut)*env_ad(t_axis(dur),0.004,decay)*level
def pad(freqs,dur,level=.18):
    x=np.zeros(int(SR*dur))
    for f in freqs:
        x+=tone(f,dur,'saw',detune=0.003)+tone(f*1.003,dur,'saw',detune=-0.006)
    x=lowpass(x,520)
    tt=t_axis(dur); env=np.minimum(1,tt/0.25)*np.minimum(1,(dur-tt)/0.35)
    return x*env*level/len(freqs)
roots=[73.416,73.416,87.307,98.0,73.416,73.416,58.27,55.0] # D2 D2 F2 G2 D2 D2 Bb1 A1
for b in range(bars):
    t0=b*4*beat
    # drums
    for off in [0,1.5,2.5,3.5]:
        add_st(kick(),t0+off*beat,0.62,0.0)
    for off in [1,3]:
        add_st(snare(),t0+off*beat,0.30,0.02)
    for i in range(16):
        acc=0.13 if i%4==0 else 0.065
        add_st(hat(open_=(i%8==6)),t0+i*0.25*beat,acc,-0.22 if i%2 else 0.22)
    # bass eighths
    root=roots[b]
    for i in range(8):
        f=root*(2 if (i in (3,6)) else 1)
        add_st(bass(f,0.46*beat),t0+i*0.5*beat,0.58,0.0)
    # tension arpeggio 16ths (D minor
    arp=[293.66,349.23,440.0,523.25,466.16,440.0,349.23,392.0]
    for i in range(16):
        if i%2==0 or (b%2==1 and i%4==3):
            f=arp[(i+2*b)%len(arp)]
            add_st(pluck(f,0.28*beat,0.20,'saw',decay=14,cut=1500),t0+i*0.25*beat,0.55,(-1)**i*0.35)
    # pad two bars
    if b%2==0:
        if b in (0,4): chord=[146.83,174.61,220.0]
        elif b==2: chord=[116.54,146.83,174.61]
        else: chord=[110.0,138.59,164.81]
        add_st(pad(chord,2*4*beat,0.22),t0,0.95,0.0)
# make loop seamless-ish: circular wrap of the tail portion
wrap=int(0.25*SR)
L[:wrap]+=L[-wrap:]*np.linspace(1,0,wrap); R[:wrap]+=R[-wrap:]*np.linspace(1,0,wrap)
L=fade_edges(L,0.005,0.03); R=fade_edges(R,0.005,0.03)
# normalize stereo
pk=max(np.max(np.abs(L)),np.max(np.abs(R))) or 1
L=L*0.88/pk; R=R*0.88/pk
write_wav('monster_chase_loop.wav',stereo(L,R))
# ---------- Bubble cast ----------
D=0.42; t=t_axis(D)
whoosh=highpass(rng.normal(0,1,len(t)),700)*np.exp(-((t-0.11)/0.10)**2)*0.16
plip=np.sin(2*np.pi*(420+680*np.exp(-t*18))*t)*env_ad(t,0.006,18)*0.45
mix=whoosh+plip
write_wav('bubble_cast.wav',fade_edges(mix,0.003,0.04))
# ---------- Bubble trap / pop ----------
D=0.75; mix=np.zeros(int(SR*D))
t=t_axis(0.35); pop=np.sin(2*np.pi*(180+300*np.exp(-t*25))*t)*env_ad(t,0.003,16)*0.65
add(mix,pop,0,1.0)
tt=t_axis(0.6); fizz=highpass(rng.normal(0,1,len(tt)),2500)*np.exp(-tt*12)*0.12; add(mix,fizz,0.03,1.0)
for k in range(4):
    tt=t_axis(0.16); f=700*(1.34**k); add(mix,(np.sin(2*np.pi*f*tt)*np.sin(np.pi*np.clip(tt/0.16,0,1))**2)*0.14,0.06+k*0.055,1.0)
write_wav('bubble_trap.wav',fade_edges(mix,0.003,0.06))
# ---------- Revive armor ----------
D=1.4; mix=np.zeros(int(SR*D))
for k,(f,at) in enumerate([(523.25,0.0),(659.25,0.12),(783.99,0.24),(1046.5,0.36),(1318.5,0.48)]):
    tt=t_axis(0.8); env=np.exp(-tt*4.2)
    x=(np.sin(2*np.pi*f*tt)+0.25*np.sin(2*np.pi*f*2*tt))*env*0.22
    add(mix,x,at,1.0)
tt=t_axis(0.9); low=np.sin(2*np.pi*110*tt)*env_ad(tt,0.02,4)*0.22
add(mix,low,0.0,1.0)
write_wav('revive_armor.wav',fade_edges(mix,0.004,0.1))

# ---------- 2026-12-23 v1.9 player-interaction sound set ----------
# Running footstep (short, low, repeated while sprinting)
D=0.20; mix=np.zeros(int(SR*D)); t=t_axis(D)
thump=np.sin(2*np.pi*(48+73*np.exp(-t*34))*t)*env_ad(t,0.003,28)
scuff=lowpass(highpass(rng.normal(0,1,len(t)),240),1800)*env_ad(t,0.002,34)*0.35
add(mix,thump,0,0.72); add(mix,scuff,0.004,0.46)
write_wav('player_step.wav',fade_edges(mix,0.003,0.045))

# Door open: old hinge creak + latch
D=0.78; mix=np.zeros(int(SR*D))
t=t_axis(0.65); f=108+58*np.sin(2*np.pi*1.35*t)+135*t
creak=np.sin(2*np.pi*np.cumsum(f)/SR)*env_ad(t,0.04,3.0)*0.26
creak+=0.18*np.sin(2*np.pi*(f*2.02)*t)*env_ad(t,0.05,5.5)
add(mix,creak,0.03,1.0)
tt=t_axis(0.22); latch=highpass(rng.normal(0,1,len(tt)),1800)*np.exp(-tt*38)*0.5
latch+=np.sin(2*np.pi*180*tt)*np.exp(-tt*30)*0.38
add(mix,latch,0.34,1.0)
tt=t_axis(0.35); low=np.sin(2*np.pi*64*tt)*env_ad(tt,0.02,14)*0.38
add(mix,low,0.26,1.0)
write_wav('door_open.wav',fade_edges(mix,0.006,0.09))

# Door close: swing whoosh, wood thump, latch
D=0.62; mix=np.zeros(int(SR*D))
tt=t_axis(0.38); whoosh=lowpass(rng.normal(0,1,len(tt)),500)*np.sin(np.pi*np.clip(tt/0.38,0,1))**2*0.25
add(mix,whoosh,0.0,1.0)
tt=t_axis(0.34); thud=np.sin(2*np.pi*(58+100*np.exp(-tt*28))*tt)*env_ad(tt,0.004,18)*0.75
add(mix,thud,0.23,1.0)
tt=t_axis(0.14); latch=highpass(rng.normal(0,1,len(tt)),2200)*np.exp(-tt*45)*0.42
add(mix,latch,0.29,1.0)
write_wav('door_close.wav',fade_edges(mix,0.004,0.08))

# Chest open: lid creak + latch clunk + golden shimmer
D=1.05; mix=np.zeros(int(SR*D))
tt=t_axis(0.42); f=145+90*np.sin(2*np.pi*1.8*tt)+180*tt
lid=np.sin(2*np.pi*np.cumsum(f)/SR)*env_ad(tt,0.025,4.2)*0.20
lid+=0.11*np.sin(2*np.pi*(f*1.98)*tt)*env_ad(tt,0.04,6.0)
add(mix,lid,0.02,1.0)
tt=t_axis(0.24); clunk=highpass(rng.normal(0,1,len(tt)),1600)*np.exp(-tt*36)*0.45
clunk+=np.sin(2*np.pi*120*tt)*np.exp(-tt*24)*0.45
add(mix,clunk,0.32,1.0)
for k,(freq,at) in enumerate([(1046.5,0.33),(1318.5,0.39),(1567.98,0.45),(2093.0,0.51)]):
    tt=t_axis(0.35); add(mix,(np.sin(2*np.pi*freq*tt)+0.2*np.sin(2*np.pi*freq*2*tt))*np.exp(-tt*8.5)*0.11,at,1.0)
write_wav('chest_open.wav',fade_edges(mix,0.005,0.12))

# Item pickup: two bright plucks
D=0.52; mix=np.zeros(int(SR*D))
for k,(freq,at,amp) in enumerate([(783.99,0.0,0.36),(1046.5,0.085,0.28),(1318.5,0.17,0.18)]):
    tt=t_axis(0.36); x=(np.sin(2*np.pi*freq*tt)+0.28*np.sin(2*np.pi*freq*2.005*tt))*np.exp(-tt*9.0)*amp
    add(mix,x,at,1.0)
for k in range(3):
    tt=t_axis(0.09); add(mix,highpass(rng.normal(0,1,len(tt)),5200)*np.exp(-tt*55)*0.06,0.02+k*0.06,1.0)
write_wav('item_pickup.wav',fade_edges(mix,0.004,0.09))

# Item use: shimmering rise
D=0.72; mix=np.zeros(int(SR*D))
t=t_axis(0.65); ph=np.cumsum(2*np.pi*(260+520*t*t))/SR
sweep=np.sin(ph)*0.16*env_ad(t,0.04,3.8)
sweep+=np.sin(ph*1.5+0.7)*0.08*env_ad(t,0.04,5.0)
add(mix,sweep,0.01,1.0)
for k,(freq,at) in enumerate([(880.0,0.02),(1174.66,0.10),(1567.98,0.18)]):
    tt=t_axis(0.44); add(mix,(np.sin(2*np.pi*freq*tt)+0.18*np.sin(2*np.pi*freq*2.01*tt))*np.exp(-tt*8.0)*0.16,at,1.0)
write_wav('item_use.wav',fade_edges(mix,0.005,0.11))

# Item drop: dull thud and small clatter
D=0.46; mix=np.zeros(int(SR*D))
tt=t_axis(0.30); thud=np.sin(2*np.pi*(58+130*np.exp(-tt*30))*tt)*env_ad(tt,0.004,20)*0.72
add(mix,thud,0.0,1.0)
for k in range(3):
    tt=t_axis(0.10); clink=highpass(rng.normal(0,1,len(tt)),1400)*np.exp(-tt*40)*0.22
    add(mix,clink,0.04+k*0.055,1.0)
write_wav('item_drop.wav',fade_edges(mix,0.003,0.08))

# Flashlight switch click
D=0.11; mix=np.zeros(int(SR*D)); tt=t_axis(D)
click=highpass(rng.normal(0,1,len(tt)),2600)*np.exp(-tt*90)*0.62
click+=np.sin(2*np.pi*1450*tt)*np.exp(-tt*120)*0.22
add(mix,click,0.0,1.0)
write_wav('flashlight_click.wav',fade_edges(mix,0.001,0.025))

print('v1.9 interaction sound set written')
