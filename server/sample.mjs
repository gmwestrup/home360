import { addDays, insert, today } from './domain.mjs';

export function loadSample(state) {
  const property = insert(state, 'properties', { name: 'Sample Home', address: 'Example property' });
  const make = (type, fields) => insert(state, type, fields, property.id);
  const date = (days) => addDays(today(), days);
  const items = [
    ['Central HVAC', 'Home systems', 'Carrier', 'Utility room', 6200, 8300, 13],
    ['Kitchen refrigerator', 'Appliances', 'Samsung', 'Kitchen', 2499, 2800, 12],
    ['Whole-house generator', 'Home systems', 'Generac', 'Outside', 5100, 6500, 15],
    ['Water heater', 'Home systems', 'Rheem', 'Utility room', 1180, 1650, 10],
    ['Garage workbench', 'Tools & equipment', 'Husky', 'Garage', 460, 550, 16],
    ['Family SUV', 'Vehicles', 'Toyota', 'Garage', 28500, 32500, 13],
  ].map(([name, category, brand, location, price, replacementCost, usefulLife], i) =>
    make('assets', { name, category, brand, location, price, replacementCost, usefulLife, condition: 'Good',
      purchased: date(-(usefulLife - (i % 4) - 1) * 365) }));
  const hvac = make('contractors', { name: 'Sample Heating & Air', category: 'HVAC' });
  make('tasks', { name: 'Replace HVAC filter', assetId: items[0].id, due: date(-2), interval: 90, contractorId: hvac.id });
  make('tasks', { name: 'Service whole-house generator', assetId: items[2].id, due: date(3), interval: 365 });
  make('tasks', { name: 'Inspect water heater', assetId: items[3].id, due: date(6), interval: 365 });
  make('tasks', { name: 'Test smoke detectors', due: date(9), interval: 30 });
  make('tasks', { name: 'Rotate tires', assetId: items[5].id, dueMileage: 72000, mileageInterval: 6000 });
  make('warranties', { name: 'Manufacturer coverage', assetId: items[1].id, expiry: date(28), contact: 'See the purchase receipt' });
  make('warranties', { name: 'Extended protection', assetId: items[2].id, expiry: date(72) });
  for (const [name, category, amount, days] of [
    ['Home mortgage', 'Mortgage', 2650, 4], ['Electric & water', 'Utilities', 305, 12],
    ['Homeowners insurance', 'Insurance', 220, 17], ['Fiber internet', 'Internet & phone', 85, 21],
    ['Streaming services', 'Subscription', 39, 26],
  ]) make('recurring', { name, category, amount, frequency: 'Monthly', due: date(days), status: 'Active' });
  const project = make('projects', { name: 'Refresh the laundry room', status: 'Planning', budget: 1300, due: date(60) });
  make('expenses', { name: 'Paint samples', category: 'Project', amount: 29, paid: date(-1), projectId: project.id });
  make('vehicles', { name: 'Family SUV', assetId: items[5].id, odometer: 71452, registration: date(68) });
  return property;
}

