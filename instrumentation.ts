export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    // Warm the database schema and resume any invoice jobs left mid-flight.
    const { recoverPendingJobs } = await import('./lib/pipeline/queue')
    recoverPendingJobs()
  }
}
