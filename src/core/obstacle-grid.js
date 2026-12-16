// Block-local candidates for the read-only obstacle list of one traffic tick.
// Match input order so tied leaders and contacts have the same priority.
export class ObstacleGrid {
  cells=new Map();
  pool=[];
  begin(list) {
    this.list=list.length>=20 ? list : null;
    this.cells.clear();
  }
  query(list,x,z,reach) {
    if (list!==this.list || reach>60) return list;
    const i=Math.floor(x/96), j=Math.floor(z/96), key=i*1048576+j;
    let cell=this.cells.get(key);
    if (cell) return cell;
    const n=this.cells.size;
    if (n>=128) return list;
    cell=this.pool[n] ||= [];
    const cx=96*i+48, cz=96*j+48;
    for(let k=0;k<list.length;k++) {
      const o=list[k];
      const pad=(o.convoy?1.33:0)+(o.dims?(o.dims.L+o.dims.W)*.5:o.r+.18);
      const limit=48+60+pad;
      if (Math.abs(o.x-cx)>limit || Math.abs(o.z-cz)>limit) continue;
      cell.push(o);
    }
    this.cells.set(key,cell);
    return cell;
  }
  end() {
    for(let i=0;i<this.cells.size;i++) this.pool[i].length=0;
    this.list=null;
  }
}
