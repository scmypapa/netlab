package queries

import "context"

// Keep the write-only entry points for callers that do not need the exact
// set of environments changed by an observation.
type ApplyNodeObservationParams = ApplyNodeObservationEventsParams

func (q *Queries) ApplyNodeObservation(ctx context.Context, input ApplyNodeObservationParams) error {
	_, err := q.ApplyNodeObservationEvents(ctx, input)
	return err
}

func (q *Queries) MarkObservedNodeOffline(ctx context.Context, id string) error {
	_, err := q.MarkObservedNodeOfflineEvents(ctx, id)
	return err
}
