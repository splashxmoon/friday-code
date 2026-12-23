/** A model id as its tool reports it, plain: no date ("-20251101"), no context tag ("[1m]"), no provider ("anthropic/"). */
export const plainModel = (id: string) =>
  id
    .trim()
    .toLowerCase()
    .replace(/^[a-z-]+\//, "")
    .replace(/\[[^\]]*\]$/, "")
    .replace(/-\d{8}$/, "");
