/** Why a page couldn't load, with a way to ask again. retry comes from useData: null when asking again can't help. */
export const LoadError = ({ err, retry }: { err: string; retry: (() => void) | null }) => (
  <p className="error" role="alert">{err}{retry && <> <button type="button" className="link-btn" onClick={retry}>Try again</button></>}</p>
);
