//! Pure corner-anchoring and zero-daemon cross-app stacking geometry.

use serde::{Deserialize, Serialize};

/// Screen corner where desktop overlay notifications anchor.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Corner {
    #[default]
    Br,
    Tr,
    Bl,
    Tl,
}

impl Corner {
    pub fn as_str(self) -> &'static str {
        match self {
            Corner::Br => "br",
            Corner::Tr => "tr",
            Corner::Bl => "bl",
            Corner::Tl => "tl",
        }
    }
}

/// Monitor work area in physical pixels (excluding taskbar).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WorkArea {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

/// Bounding rectangle in physical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PixelRect {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

/// Fixed-height overlay window bounds and the clipped visible card band inside it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OverlayGeometry {
    pub win_x: i32,
    pub win_y: i32,
    pub win_w: i32,
    pub win_h: i32,
    pub rgn_top: i32,
    pub rgn_bottom: i32,
}

/// The visible band of an app's overlay, and its place among the others.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PlacedOverlay {
    pub rect: PixelRect,
    /// Its turn, taken when it was shown: lower ones are nearer the corner. An app with Fuzen-Kit 0.13.8 or
    /// older has none.
    pub turn: Option<isize>,
    /// Only settles ties.
    pub id: isize,
}

/// The turn of an overlay that is about to be shown: after all the others.
pub fn next_turn(peers: &[PlacedOverlay]) -> isize {
    peers.iter().filter_map(|peer| peer.turn).max().unwrap_or(0) + 1
}

impl PlacedOverlay {
    /// Whether it sits between `other` and `corner`. Positions only count next to an app without turns, since
    /// they can be out of order for a moment while several stacks move.
    pub fn is_nearer(&self, other: &PlacedOverlay, corner: Corner) -> bool {
        if let (Some(own), Some(theirs)) = (self.turn, other.turn) {
            return (own, self.id) < (theirs, other.id);
        }
        let distance = |overlay: &PlacedOverlay| match corner {
            Corner::Br | Corner::Bl => -overlay.rect.bottom,
            Corner::Tr | Corner::Tl => overlay.rect.top,
        };
        (distance(self), self.id) < (distance(other), other.id)
    }
}

/// The overlays that `own` has to clear: all of them while it isn't shown yet, then only those between it and
/// the corner. If it also cleared those farther out, it would jump over them each time it changes, and they
/// over it in turn.
pub fn overlays_to_clear(
    corner: Corner,
    own: Option<PlacedOverlay>,
    peers: &[PlacedOverlay],
) -> Vec<PixelRect> {
    peers
        .iter()
        .filter(|peer| own.is_none_or(|own| peer.is_nearer(&own, corner)))
        .map(|peer| peer.rect)
        .collect()
}

/// Computes a stable, fixed-height overlay window rect anchored in `corner` alongside the
/// vertical `[rgn_top, rgn_bottom]` band occupied by visible toast cards for `SetWindowRgn`.
#[allow(clippy::too_many_arguments)]
pub fn compute_overlay_geometry(
    work_area: WorkArea,
    corner: Corner,
    width_px: i32,
    max_height_px: i32,
    visible_height_px: i32,
    margin_px: i32,
    gap_px: i32,
    peer_rects: &[PixelRect],
) -> OverlayGeometry {
    let (vis_x, vis_y, width, vis_h) = compute_stacked_rect(
        work_area,
        corner,
        width_px,
        visible_height_px,
        margin_px,
        gap_px,
        peer_rects,
    );
    let available_h = (work_area.bottom - work_area.top - margin_px * 2).max(64);
    let fixed_h = max_height_px.min(available_h).max(vis_h);

    let (win_y, win_h, rgn_top, rgn_bottom) = match corner {
        Corner::Br | Corner::Bl => {
            let vis_bottom = vis_y + vis_h;
            let max_above = (vis_bottom - (work_area.top + margin_px)).max(vis_h);
            let win_h = fixed_h.min(max_above);
            let win_y = vis_bottom - win_h;
            let rgn_top = (win_h - vis_h).max(0);
            (win_y, win_h, rgn_top, win_h)
        }
        Corner::Tr | Corner::Tl => {
            let vis_top = vis_y;
            let max_below = ((work_area.bottom - margin_px) - vis_top).max(vis_h);
            let win_h = fixed_h.min(max_below);
            let rgn_bottom = vis_h.min(win_h);
            (vis_top, win_h, 0, rgn_bottom)
        }
    };

    OverlayGeometry {
        win_x: vis_x,
        win_y,
        win_w: width,
        win_h,
        rgn_top,
        rgn_bottom,
    }
}

/// Computes `(x, y, width, height)` for an overlay window anchored in `corner`,
/// stacking away from any visible peer overlay rects occupying the same horizontal
/// column with an exact `gap_px` separation.
pub fn compute_stacked_rect(
    work_area: WorkArea,
    corner: Corner,
    width_px: i32,
    height_px: i32,
    margin_px: i32,
    gap_px: i32,
    peer_rects: &[PixelRect],
) -> (i32, i32, i32, i32) {
    let available_w = (work_area.right - work_area.left - margin_px * 2).max(120);
    let available_h = (work_area.bottom - work_area.top - margin_px * 2).max(64);
    let width = width_px.min(available_w);
    let height = height_px.min(available_h);

    let x = match corner {
        Corner::Br | Corner::Tr => work_area.right - margin_px - width,
        Corner::Bl | Corner::Tl => work_area.left + margin_px,
    };
    let right = x + width;

    let overlapping_peers = peer_rects
        .iter()
        .filter(|peer| peer.right > x && peer.left < right);

    let raw_y = match corner {
        Corner::Br | Corner::Bl => {
            let base_y = work_area.bottom - margin_px - height;
            let highest_top = overlapping_peers
                .filter(|peer| peer.top > work_area.top && peer.bottom <= work_area.bottom)
                .map(|peer| peer.top)
                .min();
            match highest_top {
                Some(top) => (top - gap_px - height).min(base_y),
                None => base_y,
            }
        }
        Corner::Tr | Corner::Tl => {
            let base_y = work_area.top + margin_px;
            let lowest_bottom = overlapping_peers
                .filter(|peer| peer.bottom < work_area.bottom && peer.top >= work_area.top)
                .map(|peer| peer.bottom)
                .max();
            match lowest_bottom {
                Some(bottom) => (bottom + gap_px).max(base_y),
                None => base_y,
            }
        }
    };

    let min_y = work_area.top + margin_px;
    let max_y = (work_area.bottom - margin_px - height).max(min_y);
    let y = raw_y.clamp(min_y, max_y);
    (x, y, width, height)
}

#[cfg(test)]
mod tests {
    use super::*;

    const AREA: WorkArea = WorkArea {
        left: 0,
        top: 0,
        right: 1920,
        bottom: 1032,
    };

    #[test]
    fn anchors_in_all_four_corners_without_peers() {
        assert_eq!(
            compute_stacked_rect(AREA, Corner::Br, 384, 120, 12, 8, &[]),
            (1524, 900, 384, 120)
        );
        assert_eq!(
            compute_stacked_rect(AREA, Corner::Tr, 384, 120, 12, 8, &[]),
            (1524, 12, 384, 120)
        );
        assert_eq!(
            compute_stacked_rect(AREA, Corner::Bl, 384, 120, 12, 8, &[]),
            (12, 900, 384, 120)
        );
        assert_eq!(
            compute_stacked_rect(AREA, Corner::Tl, 384, 120, 12, 8, &[]),
            (12, 12, 384, 120)
        );
    }

    #[test]
    fn stacks_simultaneous_apps_with_exact_gap() {
        let peer1 = PixelRect {
            left: 1524,
            top: 900,
            right: 1908,
            bottom: 1020,
        };
        let peer2 = PixelRect {
            left: 1524,
            top: 792,
            right: 1908,
            bottom: 892,
        };
        let (x, y, w, h) = compute_stacked_rect(AREA, Corner::Br, 384, 110, 12, 8, &[peer1, peer2]);
        assert_eq!((x, y, w, h), (1524, 674, 384, 110));

        // Top-right stacks downward below peer.
        let tr_peer = PixelRect {
            left: 1524,
            top: 12,
            right: 1908,
            bottom: 132,
        };
        assert_eq!(
            compute_stacked_rect(AREA, Corner::Tr, 384, 100, 12, 8, &[tr_peer]),
            (1524, 140, 384, 100)
        );
    }

    #[test]
    fn clamps_to_tiny_work_areas_and_ignores_other_corners() {
        let tiny = WorkArea {
            left: 0,
            top: 0,
            right: 320,
            bottom: 240,
        };
        assert_eq!(
            compute_stacked_rect(tiny, Corner::Br, 384, 600, 12, 8, &[]),
            (12, 12, 296, 216)
        );

        let left_peer = PixelRect {
            left: 12,
            top: 900,
            right: 396,
            bottom: 1020,
        };
        assert_eq!(
            compute_stacked_rect(AREA, Corner::Br, 384, 120, 12, 8, &[left_peer]),
            (1524, 900, 384, 120)
        );
    }

    /// Apps whose stacks change height one after the other, each told only when one nearer the corner did.
    struct Desk {
        corner: Corner,
        heights: Vec<i32>,
        shown: Vec<Option<PixelRect>>,
        turns: Vec<Option<isize>>,
        has_turns: bool,
    }

    impl Desk {
        fn new(corner: Corner, apps: usize) -> Self {
            Self {
                corner,
                heights: vec![0; apps],
                shown: vec![None; apps],
                turns: vec![None; apps],
                has_turns: true,
            }
        }

        fn placed(&self, app: usize) -> Option<PlacedOverlay> {
            let id = isize::try_from(app).unwrap();
            let turn = self.turns[app];
            self.shown[app].map(|rect| PlacedOverlay { rect, turn, id })
        }

        fn place(&mut self, app: usize) {
            let peers: Vec<_> = (0..self.shown.len())
                .filter(|peer| *peer != app)
                .filter_map(|peer| self.placed(peer))
                .collect();
            if self.shown[app].is_none() && self.has_turns {
                self.turns[app] = Some(next_turn(&peers));
            }
            let clear = overlays_to_clear(self.corner, self.placed(app), &peers);
            let (x, y, w, h) =
                compute_stacked_rect(AREA, self.corner, 384, self.heights[app], 12, 8, &clear);
            let next = PixelRect {
                left: x,
                top: y,
                right: x + w,
                bottom: y + h,
            };
            if self.shown[app].replace(next) != Some(next) {
                self.tell_farther(app);
            }
        }

        fn tell_farther(&mut self, app: usize) {
            let own = self.placed(app).unwrap();
            for peer in 0..self.shown.len() {
                if self
                    .placed(peer)
                    .is_some_and(|placed| own.is_nearer(&placed, self.corner))
                {
                    self.place(peer);
                }
            }
        }

        fn resize(&mut self, app: usize, height: i32) {
            self.heights[app] = height;
            self.place(app);
        }

        fn hide(&mut self, app: usize) {
            self.shown[app] = None;
            for peer in 0..self.shown.len() {
                if self.shown[peer].is_some() {
                    self.place(peer);
                }
            }
        }

        fn edges(&self) -> Vec<Option<(i32, i32)>> {
            self.shown
                .iter()
                .map(|rect| rect.map(|rect| (rect.top, rect.bottom)))
                .collect()
        }
    }

    #[test]
    fn stacks_never_jump_over_each_other_when_they_change_height() {
        let mut desk = Desk::new(Corner::Br, 3);
        desk.resize(0, 280);
        desk.resize(1, 120);
        desk.resize(2, 100);
        assert_eq!(
            desk.edges(),
            [Some((740, 1020)), Some((612, 732)), Some((504, 604))]
        );
        // The lowest one loses a card, and the others come down.
        desk.resize(0, 180);
        assert_eq!(
            desk.edges(),
            [Some((840, 1020)), Some((712, 832)), Some((604, 704))]
        );
        // It gets several more, past the whole one above it.
        desk.resize(0, 420);
        assert_eq!(
            desk.edges(),
            [Some((600, 1020)), Some((472, 592)), Some((364, 464))]
        );
        // The middle one changes without moving the lowest.
        desk.resize(1, 60);
        assert_eq!(
            desk.edges(),
            [Some((600, 1020)), Some((532, 592)), Some((424, 524))]
        );
        desk.hide(0);
        assert_eq!(desk.edges(), [None, Some((960, 1020)), Some((852, 952))]);
        // One that comes back goes over the others.
        desk.resize(0, 100);
        assert_eq!(
            desk.edges(),
            [Some((744, 844)), Some((960, 1020)), Some((852, 952))]
        );
    }

    #[test]
    fn an_app_without_turns_is_placed_by_where_it_is() {
        let mut desk = Desk::new(Corner::Br, 2);
        desk.has_turns = false;
        desk.resize(0, 280);
        desk.resize(1, 120);
        desk.resize(0, 180);
        assert_eq!(desk.edges(), [Some((840, 1020)), Some((712, 832))]);
    }

    #[test]
    fn stacks_at_the_top_keep_their_order_too() {
        let mut desk = Desk::new(Corner::Tr, 2);
        desk.resize(0, 200);
        desk.resize(1, 100);
        desk.resize(0, 120);
        assert_eq!(desk.edges(), [Some((12, 132)), Some((140, 240))]);
    }

    #[test]
    fn two_stacks_in_the_same_place_settle_which_one_moves() {
        let mut desk = Desk::new(Corner::Br, 2);
        desk.heights = vec![100, 100];
        desk.resize(1, 100);
        desk.shown[0] = desk.shown[1];
        desk.turns[0] = desk.turns[1];
        desk.place(0);
        desk.place(1);
        assert_eq!(desk.edges(), [Some((920, 1020)), Some((812, 912))]);
    }

    #[test]
    fn fixed_height_geometry_stays_invariant_across_stack_changes() {
        let mut br_rects = Vec::new();
        let mut tr_rects = Vec::new();
        for vis_h in [112, 212, 310, 212, 112] {
            let (vis_x, vis_y, _, actual_h) =
                compute_stacked_rect(AREA, Corner::Br, 384, vis_h, 12, 8, &[]);
            let geom = compute_overlay_geometry(AREA, Corner::Br, 384, 640, vis_h, 12, 8, &[]);
            assert_eq!(geom.win_x, vis_x);
            assert_eq!(geom.win_y + geom.rgn_top, vis_y);
            assert_eq!(geom.win_y + geom.rgn_bottom, vis_y + actual_h);
            br_rects.push((geom.win_x, geom.win_y, geom.win_w, geom.win_h));

            let (tr_x, tr_y, _, tr_h) =
                compute_stacked_rect(AREA, Corner::Tr, 384, vis_h, 12, 8, &[]);
            let tr_geom = compute_overlay_geometry(AREA, Corner::Tr, 384, 640, vis_h, 12, 8, &[]);
            assert_eq!(tr_geom.win_x, tr_x);
            assert_eq!(tr_geom.win_y + tr_geom.rgn_top, tr_y);
            assert_eq!(tr_geom.win_y + tr_geom.rgn_bottom, tr_y + tr_h);
            tr_rects.push((tr_geom.win_x, tr_geom.win_y, tr_geom.win_w, tr_geom.win_h));
        }
        assert!(br_rects.windows(2).all(|w| w[0] == w[1]));
        assert!(tr_rects.windows(2).all(|w| w[0] == w[1]));
        assert_eq!(br_rects[0], (1524, 380, 384, 640));
        assert_eq!(tr_rects[0], (1524, 12, 384, 640));
    }

    #[test]
    fn fixed_height_geometry_stacks_above_peer_and_clamps_to_work_area() {
        let peer_below = PixelRect {
            left: 1524,
            top: 860,
            right: 1908,
            bottom: 1020,
        };
        let geom = compute_overlay_geometry(AREA, Corner::Br, 384, 640, 120, 12, 8, &[peer_below]);
        assert_eq!(geom.win_y + geom.rgn_bottom, 852);
        assert_eq!(geom.win_y + geom.rgn_top, 732);
        assert!(geom.win_y >= AREA.top + 12);

        let high_peer = PixelRect {
            left: 1524,
            top: 220,
            right: 1908,
            bottom: 1020,
        };
        let clamped =
            compute_overlay_geometry(AREA, Corner::Br, 384, 640, 120, 12, 8, &[high_peer]);
        assert_eq!(clamped.win_y + clamped.rgn_bottom, 212);
        assert_eq!(clamped.win_y, 12);
        assert_eq!(clamped.win_h, 200);
        assert_eq!(clamped.rgn_top, 80);
        assert_eq!(clamped.rgn_bottom, 200);
    }
}
