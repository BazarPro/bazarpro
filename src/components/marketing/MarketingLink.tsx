import { useMarketing, type MarketingLinkProps } from './marketingEnv';

/** A link from a marketing page, to another one (`page`) or into the app (`app`). */
export function MarketingLink(props: MarketingLinkProps) {
  const { Link } = useMarketing();
  return <Link {...props} />;
}
