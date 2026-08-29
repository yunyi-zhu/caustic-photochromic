#ifndef _GLVIEWER_H_
#define _GLVIEWER_H_

// Headless stub replacing the Qt/OpenGL viewer.
class Scene;

class GlViewer
{
public:
    void set_scene(Scene*) {}
    void repaint() {}
};

#endif // _GLVIEWER_H_
