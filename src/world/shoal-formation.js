const fract = (n) => n - Math.floor(n);

// Match the undisturbed formation in SHOAL_VS at the predicted crossing. Each
// fish chooses its side just once, before the nose reaches its rank.
export function rankPosition(school, course, i, phase) {
  const rank = fract((i + 0.5) * 0.618034);
  const theta = i * 2.4 + school.course + phase;
  if (school.tint < 0) {
    const h = 2 * fract((i + 0.5) * 0.414214) - 1;
    const radius = (3.3 + 3.3 * rank) * Math.sqrt(1 - h * h);
    const angle = theta + course.time * 0.48;
    return [course.x + radius * Math.cos(angle), course.y + h * 3.9, course.z + radius * Math.sin(angle)];
  }
  const banner = school.kind === 'bannerfish',
    along = (2 * rank - 1) * (banner ? 4.3 : 8.8);
  const width =
    (0.62 + Math.sin(rank * Math.PI)) *
    (banner ? 2.6 : 3.4) *
    Math.sqrt(0.09 + 0.91 * fract(i * 0.754878 + Math.abs(school.tint)));
  const sideways = Math.cos(theta + course.t * 0.8) * width,
    length = Math.hypot(course.vx, course.vz) || 1;
  return [
    course.x + (course.vx * along + course.vz * sideways) / length,
    course.y + Math.sin(theta + course.t) * width * 0.74,
    course.z + (course.vz * along - course.vx * sideways) / length,
  ];
}
