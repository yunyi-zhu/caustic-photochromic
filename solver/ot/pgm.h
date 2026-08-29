#ifndef _PGM_H_
#define _PGM_H_

// Headless replacement for the QImage-based image loading of the original
// Caustic-Design GUI. Supports ASCII (P2) and binary (P5) PGM files, plus
// box-filter rescaling to a target width (QImage::scaled equivalent).

#include <vector>
#include <string>
#include <fstream>
#include <iostream>
#include <cmath>

class PGMImage
{
private:
    unsigned m_w, m_h;
    double m_max_value;              // maxval from the PGM header
    std::vector<double> m_value;     // current (possibly rescaled) pixels
    unsigned m_ow, m_oh;             // original dimensions
    std::vector<double> m_original;  // original pixels

    static void skip_comments(std::istream& in)
    {
        in >> std::ws;
        while (in.peek() == '#')
        {
            std::string line;
            std::getline(in, line);
            in >> std::ws;
        }
    }

public:
    PGMImage()
    {
        m_w = m_h = m_ow = m_oh = 0;
        m_max_value = 0.0;
    }

    unsigned width () const { return m_w; }
    unsigned height() const { return m_h; }
    bool isNull() const { return m_value.empty(); }
    double max_value() const { return m_max_value; }
    unsigned get_index(unsigned i, unsigned j) const { return (j*width() + i); }

    // grayscale in [0, 255], matching qGray() of the original code
    double pixel(unsigned i, unsigned j) const
    {
        return m_value[get_index(i, j)] * 255.0 / m_max_value;
    }

    bool load(const std::string& filename, const int target_width = 0)
    {
        std::ifstream input(filename.c_str(), std::ios::binary);
        if (!input) return false;

        std::string header;
        input >> header;
        if (header != "P2" && header != "P5")
        {
            std::cerr << "PGMImage: unsupported format '" << header
                      << "' in " << filename << " (need P2 or P5 pgm)" << std::endl;
            return false;
        }

        skip_comments(input);
        input >> m_ow;
        skip_comments(input);
        input >> m_oh;
        skip_comments(input);
        input >> m_max_value;

        if (m_ow == 0 || m_oh == 0 || m_max_value <= 0.0) return false;

        m_original.resize(std::size_t(m_ow) * m_oh);
        if (header == "P2")
        {
            for (std::size_t i = 0; i < m_original.size(); ++i)
            {
                double value;
                if (!(input >> value)) return false;
                m_original[i] = value;
            }
        }
        else // P5
        {
            input.get(); // single whitespace after maxval
            if (m_max_value < 256.0)
            {
                std::vector<unsigned char> buf(m_original.size());
                input.read(reinterpret_cast<char*>(buf.data()), buf.size());
                if (!input) return false;
                for (std::size_t i = 0; i < buf.size(); ++i)
                    m_original[i] = double(buf[i]);
            }
            else
            {
                std::vector<unsigned char> buf(m_original.size() * 2);
                input.read(reinterpret_cast<char*>(buf.data()), buf.size());
                if (!input) return false;
                for (std::size_t i = 0; i < m_original.size(); ++i)
                    m_original[i] = double((buf[2*i] << 8) | buf[2*i+1]);
            }
        }

        rescale(target_width);
        return true;
    }

    // Rescale the original image to the given width (0 = original size)
    // using an area-averaging (box) filter.
    void rescale(int target_width)
    {
        if (target_width <= 0 || unsigned(target_width) == m_ow)
        {
            m_w = m_ow;
            m_h = m_oh;
            m_value = m_original;
            return;
        }

        double scale = double(target_width) / double(m_ow);
        unsigned nw = unsigned(target_width);
        unsigned nh = unsigned(std::max(1.0, std::floor(double(m_oh) * scale)));

        m_value.assign(std::size_t(nw) * nh, 0.0);

        double inv = 1.0 / scale;
        for (unsigned j = 0; j < nh; ++j)
        {
            unsigned j0 = unsigned(std::floor(j * inv));
            unsigned j1 = unsigned(std::ceil((j + 1) * inv));
            if (j1 > m_oh) j1 = m_oh;
            if (j0 >= j1) j0 = (j1 > 0) ? j1 - 1 : 0;
            for (unsigned i = 0; i < nw; ++i)
            {
                unsigned i0 = unsigned(std::floor(i * inv));
                unsigned i1 = unsigned(std::ceil((i + 1) * inv));
                if (i1 > m_ow) i1 = m_ow;
                if (i0 >= i1) i0 = (i1 > 0) ? i1 - 1 : 0;
                double sum = 0.0;
                unsigned count = 0;
                for (unsigned jj = j0; jj < j1; ++jj)
                    for (unsigned ii = i0; ii < i1; ++ii)
                    {
                        sum += m_original[std::size_t(jj)*m_ow + ii];
                        ++count;
                    }
                m_value[std::size_t(j)*nw + i] = (count > 0) ? sum / count : 0.0;
            }
        }
        m_w = nw;
        m_h = nh;
    }

    void save(const std::string& filename) const
    {
        std::ofstream output(filename.c_str());
        output << "P2" << std::endl;
        output << m_w << " " << m_h << std::endl;
        output << "255" << std::endl;
        for (std::size_t i = 0; i < m_value.size(); ++i)
            output << int(255.0 * m_value[i] / m_max_value) << std::endl;
    }
};

#endif
