"""GhostCommit walkthrough. Only pending orders can be cancelled."""

def can_cancel(status):
    return status != 'pending'
