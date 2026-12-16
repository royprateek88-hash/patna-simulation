// Coalescing queue. Each producer retains its data and rechecks relevance
// on admission. No callbacks carrying stale scene objects across frames.
export const Job = Object.freeze({tile:0, upload:1, plan:2, regional:3, journeys:4, routines:5, graph:6});
const delay = [1, 2, 3, 4, 5, 6, 8];

export class FrameBudget {
  constructor() {
    this.deadline = new Float64Array(delay.length);
    this.frame = 0;
    this.active = false;
    this.deferred = this.forced = 0;
  }
  begin(now = performance.now(), allowance = 5) {
    this.active = true;
    this.frame++;
    this.limit = now + allowance;
    this.busy = false;
    this.first = -1;
    let earliest = Infinity;
    for (let i=0;i<delay.length;i++) {
      const d=this.deadline[i];
      if (d && d<earliest) { this.first=i; earliest=d; }
    }
  }
  take(id, urgent=false) {
    if (!this.active) return true; // startup and standalone simulation
    const due=this.deadline[id];
    if (!urgent && (this.busy || (this.first>=0 && this.first!==id) || performance.now()>this.limit)) {
      if (!due || due>this.frame) {
        if (!due) this.deadline[id]=this.frame+delay[id];
        this.deferred++;
        return false;
      }
      this.forced++;
    }
    this.busy=true;
    this.deadline[id]=0;
    return true;
  }
  end() {
    // The producer can lose interest (e.g. a cancelled worker result).
    for (let i=0;i<delay.length;i++) if(this.deadline[i]+4<=this.frame) this.deadline[i]=0;
    this.active=false;
  }
}
export const frameBudget = new FrameBudget();
