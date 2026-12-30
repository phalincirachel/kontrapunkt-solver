// §26. Inversions are zero-based, as are scale degrees.
export function harmonicLeapException(prev,next) {
  if (!prev || !next) return false;
  const tonic64 = c => c.rootDeg===0 && c.inversion===2;
  const dominant = c => c.rootDeg===4 && c.inversion===0 && !c.isSeventh;
  if (prev.rootPc===next.rootPc) return !(prev.inversion<2 && tonic64(next));
  return (tonic64(prev) && dominant(next)) || (tonic64(next) && dominant(prev));
}
