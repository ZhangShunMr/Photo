let loading
export function detector() {
  if (!loading)
    loading = create().catch((error) => {
      loading = null
      throw error
    })
  return loading
}

async function create() {
  const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision')
  const root = new URL('vision/', document.baseURI)
  const bundle = window.dailyVision?.()
  const vision = bundle?.vision ?? (await FilesetResolver.forVisionTasks(root.href.slice(0, -1)))
  return PoseLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: bundle?.model ?? root.href + 'pose.task', delegate: 'CPU' },
    runningMode: 'IMAGE',
    numPoses: 1,
    minPoseDetectionConfidence: 0.4,
    minPosePresenceConfidence: 0.4,
  })
}
