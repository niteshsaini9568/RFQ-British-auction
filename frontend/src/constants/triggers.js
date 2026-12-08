/** Extension triggers (assignment section 6.3), keyed by the backend's trigger_type values. */
export const TRIGGER_LABELS = {
  BID_RECEIVED: 'Bid received in last X minutes',
  ANY_RANK_CHANGE: 'Any supplier rank change in last X minutes',
  L1_CHANGE: 'Lowest bidder (L1) change in last X minutes',
};

export const TRIGGER_HELP = {
  BID_RECEIVED: 'Any new bid extends the auction.',
  ANY_RANK_CHANGE: 'Extends when the order of suppliers changes.',
  L1_CHANGE: 'Extends only when a new supplier becomes the lowest bidder.',
};
