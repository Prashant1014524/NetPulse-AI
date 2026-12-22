import { Incident } from '../models/Incident';
import { terms } from '../routes/knowledge';

export async function findVerifiedIncidents(ownerId: string, question: string) {
  const query = [...new Set(terms(question))];
  if (query.length < 2) return [];
  const incidents = await Incident.find({ ownerId, status: { $in: ['resolved', 'closed'] },
    'resolution.verifiedAt': { $exists: true } })
    .select('title resolution.notes').sort({ updatedAt: -1 }).limit(100).lean();
  return incidents.flatMap(incident => {
    const resolution = incident.resolution?.notes;
    if (!resolution) return [];
    const words = new Set(terms(incident.title + ' ' + resolution));
    const score = query.filter(word => words.has(word)).length;
    return score < 2 ? [] : [{ incidentId: String(incident._id), title: incident.title, resolution: resolution.slice(0, 500), score }];
  }).sort((a, b) => b.score - a.score).slice(0, 3)
    .map(({ incidentId, title, resolution }) => ({ incidentId, title, resolution }));
}
