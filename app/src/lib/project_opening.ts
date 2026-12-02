const openingProjects = new Map<string, Promise<unknown>>();

/**
 * Runs `open` for a project once any earlier open of the same project has settled. Opening the
 * same empty project twice (e.g. a StrictMode double effect) would create two blank documents
 * that merge in IndexedDB, so each open waits for the previous one to finish.
 */
export const openSerially = async <T>(projectId: string, open: () => Promise<T>) => {
  const previous = openingProjects.get(projectId);
  const opening = (previous?.catch(() => undefined) ?? Promise.resolve()).then(open);
  openingProjects.set(projectId, opening);
  try {
    return await opening;
  } finally {
    if (openingProjects.get(projectId) === opening) openingProjects.delete(projectId);
  }
};
