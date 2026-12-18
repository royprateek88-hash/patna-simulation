import * as THREE from 'three';
import { circleOBB } from '../core/collision.js';
import { fitAmbulance } from '../vehicles/ambulance.js';
import { PlayerVehicle } from './player.js';
import { occupants, seatedPerson } from '../core/assets.js';
import { signTexture } from '../core/tex.js';

const UNITS = [0, 1, 2, 2, 3, 4];
const REASONS = {
  checkpoint: 'Checkpoint damage', speeding: 'Checkpoint speeding', collision: 'Dangerous collision',
  vehicle: 'Vehicle theft', patrol: 'Patrol collision', pedestrian: 'Pedestrian hit', fight: 'Assault',
  pursuit: 'Prolonged pursuit', red: 'Red light violation',
};
const STOP_SECONDS = 3.8;
const LABELS = ['', 'Dispatch', 'Pursuit', 'Pursuit', 'Priority pursuit', 'Priority pursuit'];

export class Police {
  constructor(scene, traffic, world) {
    this.world = world;
    this.scene = scene;
    this.traffic = traffic;
    this.units = [];
    this.grid = new Map();
    this.pathIndex = this.pathPoint = 0;
    this.neighbours = [];
    this.obstacles = [];
    this.peak = 0;
    this.events = new Map();
    this.level = 0;
    this.time = 0;
    this.charge = 0;
    this.status = '';
    this.releaseAt = 0;
    this.active = [];
    traffic.patrols = this.active;
    for (const jeep of world?.parked || []) if (jeep.checkpointJeep && jeep.model) {
      this.markBolero(jeep.model);
      jeep.seat = this.seatDriver(jeep.model);
    }
    this.reason = '';
    this.chaseTime = 0;
  }

  get detained() { return this.time < this.releaseAt; }
  get searchSeconds() { return 8 + 2 * this.level; }

  get progress() {
    if (this.status === 'Police stop' && this.arrest && (!this.citation || this.arrest.source)) return null;
    if (this.status === 'Police stop') return this.hold / STOP_SECONDS;
    if (this.status === 'Searching') return this.charge / this.searchSeconds;
    return null;
  }

  // An unassigned city patrol can take the call itself. Keep the same
  // driver, path and model, and let only one controller move it per tick.
  patrolImpact(unit, closing) {
    if (this.detained || closing < 1.2) return;
    this.report('patrol', closing >= 8 ? 3 : closing >= 3 ? 2 : 1);
    if (unit.checkpointJeep) this.alertPost = unit;
    if (unit.service !== 'patrol' || unit.playerChase || !unit.active ||
        unit.job || unit.person || unit.progress || !unit.path) return;
    unit.playerChase = true;
    unit.stuck = 0;
    unit.accel = Math.min(0, unit.accel || 0);
    this.active.push(unit);
  }

  report(reason, minimum = 1) {
    if (this.detained || (this.events.get(reason) ?? -Infinity) > this.time) return;
    this.events.set(reason, this.time + (reason === 'checkpoint' ? 5 : 2.3));
    const before = this.level;
    this.level = Math.min(5, Math.max(minimum, this.level + 1));
    this.peak = Math.max(this.peak, this.level);
    this.reason = REASONS[reason] || 'Police alert';
    this.chaseTime = 0;
    this.lastReport = this.time;
    this.charge = 0;
    this.hold = 0;
    this.citation = !before && this.level === 1 && (reason === 'speeding' || reason === 'red');
    if (this.peak>=3 || reason==='patrol') this.arrest?.preload();
    if (!before) this.nextDispatch = this.time + 1.4;
    this.status = LABELS[this.level];
  }

  // Build in bounded slices while driving. Even an immediate alert has
  // the dispatch delay to prepare. Never retain a recycled residential lane.
  indexRoutes(limit) {
    const paths = this.traffic.paths;
    while (this.pathIndex < paths.length) {
      const path = paths[this.pathIndex];
      if (!path.residential && !path.bikesOnly) {
        const step = Math.max(1, Math.round(10 / path.spacing));
        for (let i = this.pathPoint; i < path.n; i += step) {
          const key = Math.floor(path.x[i] / 96) * 65536 + Math.floor(path.z[i] / 96);
          let cell = this.grid.get(key);
          if (!cell) this.grid.set(key, cell = []);
          cell.push(path, i);
          if (--limit === 0) { this.pathPoint = i + step; return; }
        }
      }
      this.pathIndex++;
      this.pathPoint = 0;
    }
  }

  closestRoute(target, yaw) {
    let best = null, score = 88 ** 2;
    const cx = Math.floor(target.x / 96), cz = Math.floor(target.z / 96);
    for (let x = cx - 1; x <= cx + 1; x++) for (let z = cz - 1; z <= cz + 1; z++) {
      const cell = this.grid.get(x * 65536 + z);
      if (!cell) continue;
      for (let k = 0; k < cell.length; k += 2) {
        const path = cell[k], i = cell[k+1];
        if (path.open && (i * path.spacing < 58 || i * path.spacing > path.len - 2)) continue;
        if (Math.abs((path.y?.[i] ?? 0) - target.y) > 3.8) continue;
        const d = (path.x[i]-target.x)**2 + (path.z[i]-target.z)**2;
        if (d >= score) continue;
        const facing = yaw === undefined ? 0 : (1-Math.cos(yaw-path.yaw[i]))*90;
        if (d + facing >= score) continue;
        score = d + facing;
        best = { path, s:i * path.spacing };
      }
    }
    if (best) best.s = best.path.nearest(target.x,target.z,best.s);
    return best;
  }

  // The shared graphics belong to the police fleet. A loan vehicle only
  // borrows its two plaques for the shift, including on animated doors.
  markBolero(model) {
    const {W,H,L} = model.dims;
    const map = this.livery ||= signTexture(['बिहार पुलिस','BIHAR POLICE'],{
      w:512,h:208,bg:'#13345c',font:i=>i?'bold 66px Arial':'bold 66px "Kohinoor Devanagari","Noto Sans Devanagari",Arial'
    });
    const doorLabel = this.doorLabel ||= new THREE.MeshStandardMaterial({map,roughness:.66,polygonOffset:true,polygonOffsetFactor:-1});
    const labels = [];
    model.group.updateMatrixWorld(true);
    for (const side of [-1,1]) {
      // Raycast the door panel so the decal follows each side of the actual Bolero shell.

      const z = .12*L, y = H*.5;
      const origin = model.body.localToWorld(new THREE.Vector3(side*W,y,z));
      const dir = new THREE.Vector3(-side,0,0).transformDirection(model.body.matrixWorld);
      const ray = new THREE.Raycaster(origin,dir,0,W*1.15);
      const surface = ray.intersectObject(model.model,true).find(hit=>hit.object.material && !hit.object.material.transparent &&
        Math.abs(hit.face?.normal.x ?? 0) > .52);
      if (!surface) continue;
      const plaque = new THREE.Mesh(this.labelPlane ||= new THREE.PlaneGeometry(.67,.27),doorLabel);
      plaque.rotation.y = side*Math.PI/2;
      plaque.name = 'Bihar Police door';
      plaque.position.set(model.body.worldToLocal(surface.point).x + side*.025,y,z);
      model.body.add(plaque);
      model.doors.get(side)?.pivot.attach(plaque);
      labels.push(plaque);
    }
    return labels;
  }

  seatDriver(model) {
    const driver = occupants(model.variant,model.type,model.dims,this.units.length)[0];
    const seat = driver && new THREE.Group();
    if (driver) {
      seat.position.set(driver.x,driver.y,driver.z); seat.scale.setScalar(driver.scale);
      for (const mesh of seatedPerson(driver.who,'drive')) seat.add(mesh.clone());
      model.body.add(seat);
    }
    return seat;
  }

  createUnit(service='player') {
    const pcol = new THREE.Color(0xe3e6e6);
    const medical = service === 'medical';
    const model = new PlayerVehicle(this.scene,'suv',medical ? 'Innova' : 'Bolero',{ traffic:true, patrol:true, detailed:false, paint:pcol });
    const { W,H,L } = model.dims;
    const mount = new THREE.Mesh(new THREE.BoxGeometry(W*.66,.075,.24),new THREE.MeshStandardMaterial({color:0x161c21,roughness:.46}));
    const roof = new THREE.Box3().setFromObject(model.body).max.y;
    mount.position.set(0,Math.min(H+.09,roof)+.045,-L*.14);
    const lights = [];
    const lamp = new THREE.BoxGeometry(W*.265,.115,.192);
    for (const [side,color] of [[-1,0xf71a28],[1,0x2558ff]]) {
      const mat = new THREE.MeshStandardMaterial({color,emissive:color,emissiveIntensity:.15,roughness:.26});
      const mesh = new THREE.Mesh(lamp,mat);
      mesh.position.set(side*W*.162,.095,0); mount.add(mesh); lights.push(mat);
    }
    model.body.add(mount);
    if (medical) {
      fitAmbulance(model);
      mount.position.set(0,2.055,-.32);
    } else this.markBolero(model);
    const seat = this.seatDriver(model);
    model.group.visible = false;
    const unit = { service, type: model.type, variant: model.variant, model, seat, lights, pcol, dims:model.dims, speed:0, v:{}, active:false, distance:0 };
    if (service==='player') this.units.push(unit);
    return unit;
  }

  dispatch(route, solids, camera, focus) {
    const path = route.path;
    if (path.residential || path.bikesOnly) return;
    const order = this.active.length;
    for (const distance of [105+order*32, 145+order*28, 185+order*26]) {
      const s = path.wrap(route.s-distance);
      if (path.open && route.s-s < 58) continue;
      const pose = path.sample(s,{});
      const dims = this.units[0]?.dims ?? {W:1.85,L:4.35,H:1.96};
      if (Math.hypot(pose.x-focus.x,pose.z-focus.z)<63 || this.traffic.inView({...pose,dims}) &&
          Math.hypot(pose.x-camera.position.x,pose.z-camera.position.z)<88) continue;
      if (!this.traffic.roomAt({...pose,dims},[...solids,...this.active],2)) continue;
      const unit = this.units.find(u=>!u.active) ?? this.createUnit();
      Object.assign(unit,pose,{path,s,active:true,speed:13,distance:0,accel:0,braking:false,steer:0,stuck:0});
      unit.model.group.visible = true;
      this.active.push(unit);
      return;
    }
  }

  retire(unit) {
    unit.playerChase = false;
    unit.active = false; unit.model.group.visible = false; unit.speed = 0;
    this.active.splice(this.active.indexOf(unit),1);
  }

  checkDriving(car, sites, limit) {
    this.approach = null;
    if (this.lastSite && (Math.abs(car.y-this.lastSite.y)>2.5 || Math.hypot(car.x-this.lastSite.x,car.z-this.lastSite.z)>36)) this.lastSite=null;
    for (const site of sites || []) {
      const dx = site.x - car.x, dz = site.z - car.z;
      const ahead = dx * site.tx + dz * site.tz;
      if (ahead < -8 || ahead > (site.city ? 65 : 105) || Math.abs(dx * site.nx + dz * site.nz) > (site.half ?? 4.1) ||
          Math.abs(site.y - car.y) > 2.5) continue;
      if (Math.cos(car.yaw - Math.atan2(site.tx, site.tz)) < .55) continue;
      if (site.city && this.world?.streetCls(car.x,car.z,0)<0) continue;
      this.approach = site;
      this.approachDistance=Math.max(0,Math.round(ahead/5)*5);
      if (ahead <= 2 && this.lastSite !== site) {
        this.lastSite = site;
        if (car.speed * 3.6 > limit + 5) this.report('speeding');
      }
      return;
    }
  }

  // Only a streamed, standing officer can stop the player. Check the short
  // segment against solid scenery so a wall or flyover separates the actors.
  canReach(from,to) {
    if(Math.abs(from.y-to.y)>1.6) return false;
    if(!this.world) return true;
    const n=Math.ceil(Math.hypot(from.x-to.x,from.z-to.z)/.8);
    for(let i=1;i<n;i++) {
      const x=from.x+(to.x-from.x)*i/n,z=from.z+(to.z-from.z)*i/n;
      if(this.world.bounds?.(x,z,.18,true,x,from.y) ||
        this.world.near?.(z).some(o=>circleOBB(x,z,.18,o,undefined,from.y))) return false;
    }
    return true;
  }

  update(dt, focus, carMode, solids, camera) {
    this.time += dt;
    if (this.pathIndex < this.traffic.paths.length) this.indexRoutes(this.level ? 1600 : 500);
    if (!this.level) {
      if (!this.detained && this.status) this.clear();
      return null;
    }
    if (this.time < this.nextDispatch && !this.active.length) this.route = null;
    else if (!this.routeAt || this.time >= this.routeAt) {
      this.route = this.closestRoute(focus,carMode && focus.speed>2 ? focus.yaw : undefined);
      this.routeAt = this.time + .45;
    }
    const route = this.route;
    const wanted = UNITS[this.level];
    if (route && this.time >= this.nextDispatch && this.active.length < wanted) {
      this.dispatch(route,solids,camera,focus);
      this.nextDispatch = this.time + Math.max(2,5-this.level*.5);
    }
    let near = null, nearest = Infinity, contact = null;
    const dismountRange = 14;
    const stopSpeed = Math.abs(focus.speed) < (carMode ? 1.75 : .75);
    const deployed = this.arrest?.source;
    const block = this.obstacles;
    block.length = 0;
    for (const o of solids) block.push(o);
    const base = block.length;
    for (let i=0; i<this.active.length; i++) {
      const u = this.active[i];
      const d = Math.hypot(focus.x-u.x,focus.z-u.z);
      // A patrol stranded on an old route should not occupy a dispatch
      // slot forever. Only recycle a stalled car outside the player's view.
      u.stuck = u.speed < .5 && d > 85 ? u.stuck + dt : 0;
      if (d > 390 || (u.path.open && u.s >= u.path.len-1) ||
          (u.stuck > 8 && !this.traffic.inView(u))) {
        this.retire(u);
        i--;
        continue;
      }
      const gap = route?.path===u.path ? this.traffic.rel(u.path,route.s-u.s) : d;
      let target = route ? 16 + this.level*2.8 : 9;
      if (route?.path===u.path && gap>=-5) target = Math.min(target,Math.max(0,(gap-10)*.56)+(carMode?focus.speed*.75:0));
      const fx = Math.sin(u.yaw), fz = Math.cos(u.yaw);
      block.length = base;
      for (const other of this.active) if (other !== u) block.push(other);
      const nearby = this.traffic.near(u.x,u.z,42,this.neighbours);
      for (let j=0; j<block.length+nearby.length; j++) {
        const v = j < block.length ? block[j] : nearby[j-block.length];
        if (v===u || Math.abs(v.y-u.y)>1.85) continue;
        const x = v.x-u.x, z = v.z-u.z, ahead = x*fx+z*fz;
        const w = v.dims?.W ?? 1, l = v.dims?.L ?? 1;
        if (ahead<=0 || ahead>40 || Math.abs(x*fz-z*fx)>(w+u.dims.W)*.52) continue;
        const safe = Math.max(0,ahead-(l+u.dims.L)*.5-2.2);
        target = Math.min(target,Math.sqrt(8*safe));
      }
      if (!u.path.straight(u.s)) target = Math.min(target,9.5);
      if (stopSpeed && d<dismountRange && this.canReach(u,focus)) target=0;
      // The patrol stays parked while its driver is outside, even if
      // the pursuit controller changes lanes or the suspect starts rolling.
      if (deployed === u) u.speed = u.accel = target = 0;
      const oldSpeed=u.speed, desired=THREE.MathUtils.clamp((target-u.speed)*1.9,-8,4.5);
      u.accel += THREE.MathUtils.clamp(desired-u.accel,-22*dt,16*dt);
      u.speed = Math.max(0,u.speed+u.accel*dt);
      const s = u.path.wrap(u.s+(oldSpeed+u.speed)*.5*dt);
      const pose = u.path.sample(s,u.v);
      pose.dims = u.dims;
      if (this.traffic.roomAt(pose,block,.06,true)) {
        u.distance += Math.hypot(pose.x-u.x,pose.z-u.z);
        const turn = Math.atan2(Math.sin(pose.yaw-u.yaw),Math.cos(pose.yaw-u.yaw));
        u.steer = THREE.MathUtils.lerp(u.steer??0,Math.atan2(turn*u.dims.L*.65,Math.max(.07,u.speed*dt)),1-Math.exp(-8*dt));
        Object.assign(u,pose); u.s = s;
      } else { u.speed=0; u.accel=0; }
      u.braking = u.speed < oldSpeed-.045 || target < 1;
      u.model.showTraffic(u,this.traffic.night);
      const pulse=Math.floor(this.time*12)%12, strong=1.5+this.traffic.night*3;
      u.lights[0].emissiveIntensity = pulse===0 || pulse===2 ? strong : .15;
      u.lights[1].emissiveIntensity = pulse===6 || pulse===8 ? strong : .15;
      if (Math.abs(focus.y-u.y)<2) {
        if (d<nearest) { nearest=d; near=u; }
        if ((!contact || this.arrest?.source===u) && stopSpeed && u.speed<.65 && d<dismountRange && this.canReach(u,focus)) contact=u;
      }
    }

    // A post vehicle is a fixed obstacle. Test the actual exit and walking
    // route in Arrest, since a ray from the seat hits its own shell.
    const post = this.alertPost;
    const postInRange = stopSpeed && post && Math.abs(post.y-focus.y)<1.6 &&
      Math.hypot(post.x-focus.x,post.z-focus.z)<dismountRange;
    if (postInRange && this.arrest?.source===post) contact=null;
    let atPost = postInRange && !contact ? post : null;
    if(stopSpeed && !contact && !atPost) {
      for(const post of this.world?.cityPosts || []) {
        const agent=post.agent;
        if(!agent || agent.away || agent.hp<=0 || agent.mode!=='stand' ||
           Math.abs(agent.x-focus.x)>10 || Math.abs(agent.z-focus.z)>10) continue;
        if(Math.hypot(agent.x-focus.x,agent.z-focus.z)<(carMode?9:4) && this.canReach(agent,focus)) {
          atPost=agent; break;
        }
      }
    }
    // Hold the same officer through a short loss of contact. Never
    // advance the latch or arrest timer while the suspect is moving.
    if (deployed && deployed !== (contact || atPost) &&
        (this.active.includes(deployed) || deployed === post || deployed.av) &&
        Math.abs(focus.speed) < (carMode ? 4 : 2) &&
        Math.hypot(deployed.x-focus.x,deployed.z-focus.z) < dismountRange+2 &&
        Math.abs(deployed.y-focus.y)<1.6 && !this.arrest.jobs.active) {
      this.contactGap = (this.contactGap || 0) + dt;
      if (this.contactGap < .65) {
        this.status = 'Police stop';
        return null;
      }
    } else this.contactGap = 0;
    const inContact = atPost || nearest < 53+9*this.level;
    if (inContact && carMode && focus.speed > 8 && this.level < 5) {
      this.chaseTime += dt;
      if (this.chaseTime >= 18 + this.level * 6) this.report('pursuit');
    } else this.chaseTime = Math.max(0, this.chaseTime - dt);
    if (atPost || contact) {
      this.hold = (this.hold ?? 0)+dt;
      this.status = 'Police stop';
      const ready = (this.citation && atPost) || !this.arrest ? this.hold >= STOP_SECONDS
        : this.arrest.approach(dt,contact || atPost,focus,carMode,this.citation);
      if (ready) {
        if (this.citation) {
          this.clear();
          return 'ticket';
        }
        this.level=0;
        this.approach=null;
        this.status='Busted';
        this.nearest=null;
        this.releaseAt=this.time+2.5;
        this.arrest?.detain(this);
        for (const unit of this.active) {
          unit.speed=0;unit.accel=0;unit.braking=true;
          unit.model.showTraffic(unit,this.traffic.night);
          for (const light of unit.lights) light.emissiveIntensity=.55;
        }
        return 'detained';
      }
    } else {
      if (this.arrest?.source) this.arrest.reset();
      this.hold=0;
      this.status = inContact ? (this.level===1 ? 'Police responding' : LABELS[this.level]) :
        this.time-this.lastReport>7 ? 'Searching' : LABELS[this.level];
    }
    if (this.time-this.lastReport > 7) this.charge = inContact ? Math.max(0,this.charge - dt*2) : this.charge+dt;
    if (this.charge >= this.searchSeconds) {
      this.level--;
      this.charge=0;
      while (this.active.length>UNITS[this.level]) this.retire(this.active.at(-1));
      if (!this.level) { this.clear(); return 'cleared'; }
    }
    this.nearest = near?.active ? near : null;
    return null;
  }

  get detail() {
    if (this.detained && this.arrest?.jobs.active?.arrest) return 'In custody';
    if (this.detained) return 'Release in ' + Math.ceil(this.releaseAt - this.time) + 's';
    if (!this.level) return '';
    if (this.status === 'Police stop' && !this.citation && this.arrest) return this.arrest.reach ? 'Hands up' : 'Officer approaching';
    if (this.status === 'Police stop' && this.citation && this.arrest?.source) return 'Traffic stop · Officer approaching';
    if (this.status === 'Police stop') return (this.citation ? 'Traffic ticket · ' : 'Detention · ') + Math.ceil(STOP_SECONDS - this.hold) + 's';
    if (this.status === 'Searching') return 'Next star clears in ' + Math.ceil(this.searchSeconds - this.charge) + 's';
    const n = this.active.length;
    return n ? n + (n === 1 ? ' patrol' : ' patrols') + ' responding' : 'Control room alerted';
  }

  clear() {
    this.arrest?.reset();
    this.contactGap=0;
    while (this.active.length) this.retire(this.active.at(-1));
    this.releaseAt=0; this.approach=null; this.alertPost=null;
    this.peak=0; this.citation=false;
    this.route=null;
    this.obstacles.length=this.neighbours.length=0;
    this.reason=''; this.chaseTime=0; this.events.clear();
    this.level=0; this.charge=0; this.hold=0; this.status=''; this.routeAt=0; this.nearest=null;
  }
}
