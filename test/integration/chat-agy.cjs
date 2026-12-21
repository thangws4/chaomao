exports.run = async ({ choose }) => {
  // Use a disposable third tab so the first two can still be restored.
  await choose('openChat', 'pick-chat')
}
