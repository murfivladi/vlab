// Ready-made physics labs. Values starting with "$" are bound to sliders (params).
const base = (o = {}) => ({ gravity: 9.81, drag: 0, restitution: 0.8, friction: 0.2, ground: true, collide: true, coulomb: 0, speed: 1, substeps: 16, zoom: 1, ...o });

export const templates = {
  pendulum: () => ({
    title: 'Математический маятник', mode: '2d',
    description: 'Как период зависит от длины нити и g? Измерьте T и сравните с 2π√(L/g).',
    settings: base({ gravity: '$g', ground: false }),
    params: [
      { key: 'g', label: 'g', unit: 'м/с²', min: 1, max: 25, step: 0.1, value: 9.81 },
      { key: 'L', label: 'Длина', unit: 'м', min: 0.3, max: 3, step: 0.05, value: 1.5 },
    ],
    objects: [
      { id: 'p', type: 'anchor', pos: [0, 3, 0] },
      { id: 'b', type: 'ball', pos: [1, 2, 0], radius: 0.12, mass: 1, label: 'груз' },
      { id: 'r', type: 'rod', a: 'p', b: 'b', length: '$L' },
    ],
    graph: { body: 'b', quantity: 'x' },
  }),
  spring: () => ({
    title: 'Пружинный маятник', mode: '2d',
    description: 'T = 2π√(m/k). Меняйте массу и жёсткость, следите за графиком y(t).',
    settings: base({ ground: false }),
    params: [
      { key: 'm', label: 'Масса', unit: 'кг', min: 0.1, max: 5, step: 0.1, value: 1 },
      { key: 'k', label: 'Жёсткость', unit: 'Н/м', min: 5, max: 200, step: 1, value: 40 },
      { key: 'c', label: 'Затухание', unit: '', min: 0, max: 5, step: 0.1, value: 0 },
    ],
    objects: [
      { id: 'p', type: 'anchor', pos: [0, 3.2, 0] },
      { id: 'b', type: 'ball', pos: [0, 1.6, 0], radius: 0.15, mass: '$m' },
      { id: 's', type: 'spring', a: 'p', b: 'b', k: '$k', rest: 1, damp: '$c' },
    ],
    graph: { body: 'b', quantity: 'y' },
  }),
  projectile: () => ({
    title: 'Бросок под углом', mode: '2d',
    description: 'Дальность полёта и сопротивление воздуха.',
    settings: base({ drag: '$d', restitution: 0.4, zoom: 0.5 }),
    params: [
      { key: 'vx', label: 'Vx', unit: 'м/с', min: 0, max: 10, step: 0.1, value: 4 },
      { key: 'vy', label: 'Vy', unit: 'м/с', min: 0, max: 15, step: 0.1, value: 7 },
      { key: 'd', label: 'Сопротивление', unit: '', min: 0, max: 1, step: 0.01, value: 0 },
    ],
    objects: [{ id: 'b', type: 'ball', pos: [-3.5, 0.2, 0], vel: ['$vx', '$vy', 0], radius: 0.12, mass: 1 }],
    graph: { body: 'b', quantity: 'y' },
  }),
  cradle: () => {
    const objs = [];
    for (let i = 0; i < 5; i++) {
      const x = (i - 2) * 0.3;
      objs.push({ id: 'a' + i, type: 'anchor', pos: [x, 3, 0] });
      objs.push({ id: 'b' + i, type: 'ball', pos: i === 0 ? [x - 1.2, 2.4, 0] : [x, 1.5, 0], radius: 0.15, mass: 1, color: '#ced4da' });
      objs.push({ id: 'r' + i, type: 'rod', a: 'a' + i, b: 'b' + i, length: 1.5 });
    }
    return {
      title: 'Колыбель Ньютона', mode: '3d',
      description: 'Сохранение импульса и энергии при упругих ударах.',
      settings: base({ ground: false, restitution: '$e' }),
      params: [{ key: 'e', label: 'Упругость', unit: '', min: 0, max: 1, step: 0.01, value: 1 }],
      objects: objs, graph: { quantity: 'energy' },
    };
  },
  conical: () => ({
    title: 'Конический маятник (3D)', mode: '3d',
    description: 'Груз движется по окружности. Найдите связь скорости и угла.',
    settings: base({ ground: true }),
    params: [{ key: 'v', label: 'Начальная скорость', unit: 'м/с', min: 0, max: 5, step: 0.05, value: 2.2 }],
    objects: [
      { id: 'p', type: 'anchor', pos: [0, 3, 0] },
      { id: 'b', type: 'ball', pos: [1, 1.5, 0], vel: [0, 0, '$v'], radius: 0.15, mass: 1 },
      { id: 'r', type: 'rod', a: 'p', b: 'b', length: 'auto' },
    ],
    graph: { body: 'b', quantity: 'speed' },
  }),
  charges: () => ({
    title: 'Взаимодействие зарядов', mode: '2d',
    description: 'Закон Кулона: одноимённые отталкиваются, разноимённые притягиваются.',
    settings: base({ gravity: 0, ground: false, coulomb: '$kq', restitution: 0.3 }),
    params: [{ key: 'kq', label: 'Сила взаимодействия', unit: '', min: 0, max: 5, step: 0.1, value: 1 }],
    objects: [
      { id: 'a', type: 'ball', pos: [-1, 1.5, 0], radius: 0.12, mass: 1, charge: 1, color: '#ff6b6b', label: '+' },
      { id: 'b', type: 'ball', pos: [1, 1.5, 0], vel: [0, 0.8, 0], radius: 0.12, mass: 1, charge: -1, color: '#4dabf7', label: '−' },
      { id: 'c', type: 'ball', pos: [0, 2.6, 0], radius: 0.12, mass: 1, charge: 1, color: '#ff6b6b', label: '+' },
    ],
    graph: { quantity: 'energy' },
  }),
};

export const templateNames = {
  pendulum: 'Маятник', spring: 'Пружина', projectile: 'Бросок', cradle: 'Колыбель Ньютона (3D)', conical: 'Конический маятник (3D)', charges: 'Заряды',
};
